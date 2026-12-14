import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import FAKE_VISUAL_VIEWPORT, HANG_MS, MAIN, Door, until

bundle = os.path.abspath(sys.argv[1])
fixture = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "msg-tap-browser.json")))
shots = os.environ.get("MSG_TAP_SHOTS", "")
e = fixture["expect"]

doors = []
import atexit
atexit.register(lambda: [d.stop() for d in doors])

failures = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        failures.append(what)


ACTS = "() => [...document.querySelectorAll('.fw-msg-acts .fw-msg-act')].map(b => b.dataset.action)"
BOXES = "() => [...document.querySelectorAll('.fw-msg-acts .fw-msg-act')].map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })"
GLYPH = "() => { const g = document.querySelector('.fw-msg-acts .fw-msg-glyph'); return g ? parseFloat(getComputedStyle(g).fontSize) : 0; }"
LUM = """(sel) => {
  const rgb = (s) => s.match(/[\\d.]+/g).slice(0, 3).map(Number);
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = (s) => { const [r, g, b] = rgb(s).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const b = document.querySelector(sel);
  let n = b, bg = 'rgba(0, 0, 0, 0)';
  while (n && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) { bg = getComputedStyle(n).backgroundColor; n = n.parentElement; }
  const a = L(getComputedStyle(b).color), c = L(bg);
  return (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05);
}"""
EDGE = """(sel) => {
  const m = document.querySelector('[data-msg-open]');
  const b = document.querySelector(sel);
  if (!m || !b) return null;
  const cs = getComputedStyle(b);
  const r = b.parentElement.getBoundingClientRect();
  return { edge: m.getBoundingClientRect().bottom, top: r.top, origin: cs.transformOrigin, name: cs.animationName, ms: parseFloat(cs.animationDuration) * 1000 };
}"""
HIT = "() => [...document.querySelectorAll('.fw-msg-acts .fw-msg-act')].map(b => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!e && b.contains(e); })"
RULE = "(sel) => { const m = document.querySelector(sel); const cs = getComputedStyle(m); return { shadow: cs.boxShadow, border: cs.borderLeftWidth + ' ' + cs.borderLeftStyle }; }"


def run(p, setup):
    name = setup["name"]
    w, h = setup["viewport"]
    if setup["engine"] == "webkit":
        browser = p.webkit.launch()
        args = dict(p.devices[setup["device"]])
        args["viewport"] = {"width": w, "height": h}
        args["screen"] = {"width": w, "height": h}
    else:
        browser = p.chromium.launch(args=["--no-sandbox"])
        args = {"viewport": {"width": w, "height": h}, "device_scale_factor": setup.get("scale", 1), "is_mobile": setup["touch"], "has_touch": setup["touch"]}
    touch = setup.get("touch", True)
    ctx = browser.new_context(**args)
    ctx.set_default_timeout(HANG_MS)
    ctx.add_init_script(FAKE_VISUAL_VIEWPORT)
    ctx.add_init_script("window.__copied = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { window.__copied.push(t); return Promise.resolve(); } } });")
    pg = ctx.new_page()
    errors = []
    console = []
    missing_cache = set()
    pg.on("pageerror", lambda x: errors.append(str(x)))
    pg.on("response", lambda r: missing_cache.add(r.url) if r.status == 404 and "/audio/key/" in r.url and "input-0-" in r.url else None)
    pg.on("console", lambda m: console.append((m.text, m.location.get("url", ""))) if m.type == "error" and "interactive-widget" not in m.text and "Refused to apply a stylesheet" not in m.text else None)
    d = Door(bundle, 12)
    doors.append(d)
    pg.goto(d.url + "#/gluck/" + MAIN)
    until(pg, "!!document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'")
    until(pg, "!!document.querySelector('.nodi-prose[data-settled]') && !!document.querySelector('.nodi-said')")
    tap = (lambda loc: loc.tap()) if touch else (lambda loc: loc.click())
    reply = pg.locator(".nodi-prose[data-settled] .nodi-text").last
    reply.scroll_into_view_if_needed()
    tap(reply)
    until(pg, "document.querySelectorAll('.fw-msg-acts .fw-msg-act').length > 0")
    swing = pg.evaluate(EDGE, ".fw-msg-acts .fw-msg-act")
    check(swing is not None and abs(swing["top"] - swing["edge"]) <= e["edge_px"] and swing["origin"].split()[1] in ("0px", "0"), "%s: the glyphs swing out of the reply's bottom edge, origin on the edge (%s)" % (name, swing))
    check(swing is not None and swing["name"] == "fw-msg-swing" and swing["ms"] <= e["swing_ms_max"], "%s: the swing is a snap, at most %d ms (%s)" % (name, e["swing_ms_max"], swing))
    pg.evaluate("Promise.all(document.getAnimations().map(a => a.finished.catch(() => null)))")
    check(pg.evaluate(ACTS) == e["reply"], "%s: a tap on a reply shows read aloud and copy (%s)" % (name, pg.evaluate(ACTS)))
    boxes = pg.evaluate(BOXES)
    check(boxes and all(bw >= e["target_min"] and bh >= e["target_min"] for bw, bh in boxes), "%s: every target is at least %d px (%s)" % (name, e["target_min"], boxes))
    size = pg.evaluate(GLYPH)
    check(0 < size <= e["glyph_max_px"], "%s: the glyph is small, at most %d px (%s)" % (name, e["glyph_max_px"], size))
    contrast = pg.evaluate(LUM, ".fw-msg-acts .fw-msg-act")
    check(e["contrast_min"] <= contrast <= e["contrast_max"], "%s: the glyph is quiet but legible, contrast %.2f in %.1f..%.1f" % (name, contrast, e["contrast_min"], e["contrast_max"]))
    pg.wait_for_timeout(300)
    hits = pg.evaluate(HIT)
    check(hits and all(hits), "%s: nothing covers the actions on the last reply, the drawer included (%s)" % (name, hits))
    rule = pg.evaluate(RULE, "[data-msg-open]")
    check(rule["shadow"] == "none" and rule["border"].startswith("0px"), "%s: no rule is drawn on the tapped reply (%s)" % (name, rule))
    if shots:
        pg.screenshot(path=os.path.join(shots, "%s-open.png" % name.replace(" ", "-")))
    if setup["engine"] != "webkit":
        audio = d.state()["audio"]
        tap(pg.locator(".fw-msg-act[data-action='read']"))
        until(pg, "document.querySelectorAll('.fw-msg-acts .fw-msg-act').length === 0")
        until(pg, "!!document.querySelector('.voce')")
        check(pg.locator(".voce").count() >= 1, "%s: read aloud mounts the reply's player (audio sockets %d -> %d)" % (name, audio, d.state()["audio"]))
        pg.wait_for_timeout(600)
        tap(reply)
        until(pg, "document.querySelectorAll('.fw-msg-acts .fw-msg-act').length > 0")
    tap(pg.locator(".fw-msg-act[data-action='copy']"))
    pg.wait_for_timeout(200)
    copied = pg.evaluate("window.__copied")
    check(len(copied) == 1 and len(copied[0]) > 0 and "<" not in copied[0], "%s: copy writes the reply's text to the clipboard (%r)" % (name, (copied[0][:40] if copied else None)))
    pg.wait_for_timeout(600)
    tap(reply)
    pg.wait_for_timeout(250)
    check(pg.evaluate(ACTS) == [], "%s: a second tap on the same reply closes it" % name)
    said = pg.locator(".nodi-said .nodi-said-text").last
    said.scroll_into_view_if_needed()
    tap(said)
    until(pg, "document.querySelectorAll('.fw-msg-acts .fw-msg-act').length > 0")
    check(pg.evaluate(ACTS) == e["said"], "%s: a tap on his own message shows its actions (%s)" % (name, pg.evaluate(ACTS)))
    if setup["engine"] != "webkit" and e["own_asked"]:
        source = said.inner_text().strip()
        before = len(d.state()["inputAsked"])
        tap(pg.locator(".fw-msg-act[data-action='read']"))
        pg.wait_for_selector(".nodi-said .voce[data-input-part]")
        for _ in range(50):
            if len(d.state()["inputAsked"]) > before:
                break
            pg.wait_for_timeout(50)
        asks = d.state()["inputAsked"][before:]
        check(len(asks) == 1 and asks[0]["text"] == source, "%s: own-message read aloud asks only for the tapped input, not its reply (%s)" % (name, [{"turn": a["turn"], "part": a["part"]} for a in asks]))
    if pg.evaluate(ACTS) == []:
        said.scroll_into_view_if_needed()
        tap(said)
        until(pg, "document.querySelectorAll('.fw-msg-acts .fw-msg-act').length > 0")
    head = pg.locator(".fw-h1")
    head.scroll_into_view_if_needed()
    check(pg.evaluate(ACTS) == e["said"], "%s: bringing the page head into view leaves the actions open (%s)" % (name, pg.evaluate(ACTS)))
    tap(head)
    pg.wait_for_timeout(250)
    check(pg.evaluate(ACTS) == [], "%s: a tap elsewhere closes it" % name)
    errors += [text + " at " + url for text, url in console if url not in missing_cache]
    check(not errors, "%s: no page errors %s" % (name, errors))
    browser.close()


with sync_playwright() as p:
    for setup in fixture["setups"]:
        run(p, setup)

if failures:
    print("msg tap: FAILED (%d failures)" % len(failures))
    sys.exit(1)
print("msg tap: ok")
