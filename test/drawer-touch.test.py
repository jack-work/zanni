"""figaro web's drawer under a finger, on a phone held as a home screen app.
Every row of test/fixtures/drawer-touch.json runs at the phone setups, or at
the setups it names: a fresh page attended on the mock door, the page's home
screen rules applied as an installed app applies them, the steps, then what
the screen must show. Chromium carries the notch's safe areas; WebKit has none
to emulate. A drag is a mouse on the knob, which WebKit's phone does not
deliver, so drag rows name Chromium. Shots of each row's last screen go to the
optional third argument's directory."""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import FAKE_VISUAL_VIEWPORT, HANG_MS, MAIN, Door, until

bundle = os.path.abspath(sys.argv[1])
FIXTURE = json.load(open(sys.argv[2]))
SHOTS = sys.argv[3] if len(sys.argv) > 3 else None
failures = []

LIFT = """() => { const inner = [];
  for (const sheet of document.styleSheets) for (const rule of sheet.cssRules) if (rule instanceof CSSMediaRule && rule.conditionText.includes('display-mode: standalone')) for (const r of rule.cssRules) inner.push(r.cssText);
  const s = new CSSStyleSheet(); s.replaceSync(inner.join('\\n')); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; return inner.length; }"""

FRAME = """() => {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom) 0';
  document.body.appendChild(probe);
  const s = getComputedStyle(probe);
  const top = parseFloat(s.paddingTop) || 0, bottom = parseFloat(s.paddingBottom) || 0;
  probe.remove();
  const kb = window.__kb ? window.__kb.state.kb : 0;
  return { top, bottom: innerHeight - kb - bottom, right: innerWidth };
}"""

SEEN = """([sel, f]) => [...document.querySelectorAll(sel)].map((e) => {
  const r = e.getBoundingClientRect();
  const at = document.elementFromPoint(r.left + r.width / 2, Math.min(r.top + r.height / 2, f.bottom - 1));
  const inside = r.top >= f.top - 0.5 && r.bottom <= f.bottom + 0.5 && r.left >= -0.5 && r.right <= f.right + 0.5;
  return { sel, inside, bare: !!at && (e === at || e.contains(at)), box: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] };
})"""

HIT = """(f) => {
  const owns = (e, x, y) => { const at = document.elementFromPoint(x, y); return !!at && (at === e || e.contains(at)); };
  const reach = (e, x, y, dx, dy) => { let n = 0; while (n < 40) { const nx = x + dx * (n + 1), ny = y + dy * (n + 1); if (nx < 0 || ny < 0 || nx >= innerWidth || ny >= innerHeight || !owns(e, nx, ny)) break; n++; } return n; };
  const out = [];
  for (const e of document.querySelectorAll('.zr-pit button:not(:disabled), .zr-pit [role=button], .zr-pit a[href], .zr-pit [role=treeitem], .zr-pit .zr-tree-disclosure')) {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || r.top < f.top || r.bottom > f.bottom || r.left < 0 || r.right > f.right) continue;
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (!owns(e, x, y)) continue;
    const w = reach(e, x, y, -1, 0) + reach(e, x, y, 1, 0) + 1, h = reach(e, x, y, 0, -1) + reach(e, x, y, 0, 1) + 1;
    out.push({ name: (e.getAttribute('aria-label') || e.textContent || e.className).trim().slice(0, 24), w, h });
  }
  return out;
}"""

BARE = """([sel, f]) => [...document.querySelectorAll(sel)].flatMap((e) => {
  const r = e.getBoundingClientRect();
  if (!r.width || r.top < f.top || r.bottom > f.bottom) return [];
  const owns = (x, y) => { const at = document.elementFromPoint(x, y); return !!at && (at === e || e.contains(at)); };
  const y = r.top + r.height / 2;
  return owns(r.left + r.width / 2, y) && owns(r.right - 6, y) ? [] : [(e.textContent || '').trim().slice(0, 24)];
})"""

SIZE = """(sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })"""

SCROLL = """() => { const b = document.querySelector('.zr-pit-body'); return { top: Math.round(b.scrollTop), end: Math.round(b.scrollHeight - b.clientHeight) }; }"""

LOOK = """() => {
  const pressed = (sel) => { const e = document.querySelector(sel); return e && e.getAttribute('aria-pressed'); };
  const title = document.querySelector('.fw-pit-title');
  return {
    tiles: [...document.querySelectorAll('.fw-controls .zr-pit-row')].map((r) => r.dataset.action),
    voice: pressed('.fw-voice'), hands: pressed('.fw-hands'), mics: window.__mics,
    view: title && title.lastChild ? title.lastChild.textContent.trim() : null,
  };
}"""

MICS = """() => {
  window.__mics = 0;
  const m = navigator.mediaDevices;
  if (!m || !m.getUserMedia) return;
  const ask = m.getUserMedia.bind(m);
  m.getUserMedia = (c) => { window.__mics++; return ask(c); };
}"""

STATE = """() => { const p = document.querySelector('.zr-pit'), t = document.querySelector('.fw-pit-title');
  return { snap: p ? p.dataset.snap : null, title: t ? t.textContent.trim() : null }; }"""


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def settle(pg):
    pg.evaluate("Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))")
    pg.wait_for_timeout(300)


class Finger:
    def __init__(self, ctx, pg, setup):
        self.pg = pg
        self.mouse = setup.get("mouse", False)
        self.cdp = ctx.new_cdp_session(pg) if setup["engine"] == "chromium" else None

    def tap(self, at):
        if self.mouse:
            self.pg.mouse.click(*at)
        else:
            self.pg.touchscreen.tap(*at)

    def drag(self, at, dy):
        x, y = at
        self.pg.mouse.move(x, y)
        self.pg.mouse.down()
        for i in range(1, 11):
            self.pg.mouse.move(x, y + dy * i / 10)
            self.pg.wait_for_timeout(30)
        self.pg.wait_for_timeout(200)
        self.pg.mouse.up()

    def insets(self, ins):
        if self.cdp and ins:
            self.cdp.send("Emulation.setSafeAreaInsetsOverride", {"insets": ins})


def centre(pg, js):
    r = pg.evaluate("() => { const e = " + js + "; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }")
    assert r, "nothing to touch: " + js
    return r


def step(pg, finger, setup, s, name):
    if "knob" in s:
        finger.tap(centre(pg, "document.querySelector('.zr-pit-knob')"))
    elif "tap" in s:
        finger.tap(centre(pg, "[...document.querySelectorAll('.zr-pit-body .zr-pit-row')].find((r) => (r.querySelector('.zr-pit-row-label') || r).textContent.trim() === %s)" % json.dumps(s["tap"])))
    elif "rotate" in s:
        w, h = setup["viewport"]
        wide = s["rotate"] == "landscape"
        pg.set_viewport_size({"width": h, "height": w} if wide else {"width": w, "height": h})
        finger.insets(setup.get("landscape") if wide else setup.get("insets"))
    elif "keyboard" in s:
        finger.tap(centre(pg, "document.querySelector('.zr-pit-head .zr-input')"))
        pg.evaluate("(px) => window.__kb.open(px)", s["keyboard"])
    elif "drag" in s:
        finger.drag(centre(pg, "document.querySelector('.zr-pit-knob')"), s["drag"])
    elif "spot" in s:
        finger.spot = centre(pg, "[...document.querySelectorAll('.zr-pit-body .zr-pit-row')].find((r) => (r.querySelector('.zr-pit-row-label') || r).textContent.trim() === %s)" % json.dumps(s["spot"]))
        finger.tap(finger.spot)
    elif "again" in s:
        finger.tap(finger.spot)
    elif "press" in s:
        pg.keyboard.press(s["press"])
    elif "wait" in s:
        pg.wait_for_timeout(s["wait"])
    elif "look" in s:
        got = pg.evaluate(LOOK)
        check(all(got[k] == v for k, v in s["look"].items()), "%s: %s (%s)" % (name, json.dumps(s["look"]), json.dumps(got)))
    elif "scroll" in s:
        pg.evaluate("document.querySelector('.zr-pit-body').scrollTop = 1e6")
    else:
        raise AssertionError("unknown step %s" % s)
    settle(pg)


def run(p, setup, door):
    browser = getattr(p, setup["engine"]).launch(args=setup.get("args", []))
    for row in FIXTURE["rows"]:
        name = "%s: %s" % (setup["name"], row["name"])
        w, h = setup["viewport"]
        if setup["name"] not in row.get("setups", [x["name"] for x in FIXTURE["setups"] if not x.get("mouse")]):
            continue
        print("row  %s %s %s" % (time.strftime("%H:%M:%S"), setup["engine"], row["name"]), flush=True)
        opts = dict(p.devices[setup["device"]]) if "device" in setup else {"device_scale_factor": 3, "is_mobile": not setup.get("mouse"), "has_touch": not setup.get("mouse")}
        opts["viewport"] = {"width": w, "height": h}
        opts["screen"] = {"width": w, "height": h}
        ctx = browser.new_context(**opts)
        ctx.set_default_timeout(HANG_MS)
        ctx.add_init_script(FAKE_VISUAL_VIEWPORT)
        ctx.add_init_script("(%s)()" % MICS)
        used = row.get("used", [])
        ctx.add_init_script("localStorage.setItem('fw.pit.used', %s)" % json.dumps(json.dumps({a: len(used) - i for i, a in enumerate(used)})))
        door.hands_free(row.get("gateway", {}))
        pg = ctx.new_page()
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(door.url + "#/gluck/" + MAIN)
        until(pg, "!!document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'")
        pg.wait_for_selector(".zr-pit .zr-pit-head .zr-input")
        pg.evaluate(LIFT)
        finger = Finger(ctx, pg, setup)
        finger.insets(setup.get("insets"))
        settle(pg)
        for s in row["steps"]:
            step(pg, finger, setup, s, name)
        want = row.get("expect", {})
        got = pg.evaluate(STATE)
        f = pg.evaluate(FRAME)
        if "snap" in want:
            check(got["snap"] == want["snap"], "%s: the drawer rests at %s (%s)" % (name, want["snap"], got["snap"]))
        if "title" in want:
            check(got["title"] == want["title"], "%s: the drawer shows %s (%s)" % (name, want["title"], got["title"]))
        for sel in want.get("seen", []):
            boxes = pg.evaluate(SEEN, [sel, f])
            bad = [b for b in boxes if not (b["inside"] and b["bare"])]
            check(boxes and not bad, "%s: %s on screen inside %s..%s, uncovered (%s)" % (name, sel, f["top"], f["bottom"], bad or boxes or "none"))
        for sel in want.get("bare", []):
            covered = pg.evaluate(BARE, [sel, f])
            check(not covered, "%s: nothing covers a %s on screen, middle or end (%s)" % (name, sel, covered or "none"))
        for sel, (w, h) in want.get("size", {}).items():
            sizes = pg.evaluate(SIZE, sel)
            check(sizes and all((w is None or sw == w) and (h is None or sh == h) for sw, sh in sizes), "%s: every %s is %sx%s (%s)" % (name, sel, w, h, sizes))
        if "scroll" in want:
            at = pg.evaluate(SCROLL)
            check(at["top"] > 0 and at["top"] >= at["end"] - 2, "%s: the list is still scrolled to its end (%s)" % (name, at))
        if "hit" in want:
            hits = pg.evaluate(HIT, f)
            small = [t for t in hits if t["w"] < want["hit"] or t["h"] < want["hit"]]
            check(hits and not small, "%s: %d buttons and rows on screen answer a finger across %d px (%s)" % (name, len(hits), want["hit"], small or "all"))
        check(not errors, "%s: no page errors %s" % (name, errors))
        if SHOTS:
            slug = "".join(ch if ch.isalnum() else "-" for ch in name.lower())[:60].strip("-")
            pg.screenshot(path=os.path.join(SHOTS, slug + ".png"))
        ctx.close()
        print("     retired %s %s" % (setup["engine"], time.strftime("%H:%M:%S")), flush=True)
    browser.close()


door = Door(bundle, 12)
try:
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
    with sync_playwright() as p:
        for setup in FIXTURE["setups"]:
            run(p, setup, door)
finally:
    door.stop()
if failures:
    print("drawer touch: FAILED (%d failures)" % len(failures))
    sys.exit(1)
print("drawer touch: ok")
