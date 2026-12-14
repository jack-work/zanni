import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import FAKE_VISUAL_VIEWPORT, HANG_MS, MAIN, Door, until

bundle = os.path.abspath(sys.argv[1])
fixture = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "msg-tap-row.json")))
shots = os.environ.get("MSG_TAP_ROW_SHOTS", "")
e = fixture["expect"]

doors = []
import atexit
atexit.register(lambda: [d.stop() for d in doors])

failures = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        failures.append(what)


PICK = """(pick) => {
  for (const n of document.querySelectorAll('[data-probe]')) n.removeAttribute('data-probe');
  const flow = [...document.querySelectorAll('.nodi-turn-head, .nodi-turn-body > :not(.nodi-input), .nodi-said')];
  const replies = flow.filter((n) => n.matches('.nodi-prose[data-settled]'));
  const own = flow.filter((n) => n.matches('.nodi-said[data-from="you"]'));
  const t = pick === 'middle-reply' ? replies[replies.length - 2] : pick === 'own' ? own[own.length - 1] : replies[replies.length - 1];
  const next = flow[flow.indexOf(t) + 1] || null;
  t.dataset.probe = 't';
  if (next) next.dataset.probe = 'n';
  const scroller = document.querySelector('[data-zr-scroll]');
  if (pick !== 'last-reply') {
    const r = t.getBoundingClientRect();
    scroller.scrollTop += r.top + r.height / 2 - innerHeight / 2;
  }
  return { hasNext: !!next };
}"""

SAMPLE = """(ms) => {
  window.__rows = [];
  const scroller = document.querySelector('[data-zr-scroll]');
  const top = (sel) => { const n = document.querySelector(sel); return n ? n.getBoundingClientRect().top : null; };
  const box = (n) => { if (!n) return null; const r = n.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
  const start = performance.now();
  const tick = () => {
    window.__rows.push({
      t: top('[data-probe=t]'), n: top('[data-probe=n]'), s: scroller.scrollTop,
      glyphs: [...document.querySelectorAll('.fw-msg-acts .fw-msg-glyph')].map(box),
    });
    if (performance.now() - start < ms) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}"""

REST = """() => {
  const box = (n) => { if (!n) return null; const r = n.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
  return {
    t: box(document.querySelector('[data-probe=t]')),
    n: box(document.querySelector('[data-probe=n]')),
    s: document.querySelector('[data-zr-scroll]').scrollTop,
    acts: box(document.querySelector('.fw-msg-acts')),
    buttons: [...document.querySelectorAll('.fw-msg-acts .fw-msg-act')].map(box),
    status: box(document.querySelector('.fw-status')),
    pit: box(document.querySelector('.zr-pit')),
  };
}"""


def hit(a, b):
    return a and b and a["left"] < b["right"] and b["left"] < a["right"] and a["top"] < b["bottom"] and b["top"] < a["bottom"]


def smooth(series):
    vals = [v for v in series if v is not None]
    if len(vals) < 2:
        return True, 0, 0
    steps = [abs(b - a) for a, b in zip(vals, vals[1:])]
    moved = abs(vals[-1] - vals[0])
    middle = sum(1 for v in vals if min(vals[0], vals[-1]) + 0.5 < v < max(vals[0], vals[-1]) - 0.5)
    ok = moved <= e["settle_px"] or (max(steps) <= e["max_step"] and middle >= e["min_steps"])
    return ok, max(steps), middle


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
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda x: errors.append(str(x)))
    d = Door(bundle, 12)
    doors.append(d)
    pg.goto(d.url + "#/gluck/" + MAIN)
    until(pg, "!!document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'")
    until(pg, "document.querySelectorAll('.nodi-prose[data-settled]').length >= 2 && !!document.querySelector('.nodi-said[data-from=\"you\"]')")
    for target in fixture["targets"]:
        label = "%s, %s" % (name, target["name"])
        info = pg.evaluate(PICK, target["pick"])
        pg.wait_for_timeout(300)
        before = pg.evaluate(REST)
        point = pg.locator("[data-probe=t]")
        box = point.bounding_box()
        x, y = box["x"] + min(24, box["width"] / 2), box["y"] + min(14, box["height"] / 2)
        pg.evaluate(SAMPLE, e["sample_ms"])
        if touch:
            pg.touchscreen.tap(x, y)
        else:
            pg.mouse.click(x, y)
        pg.wait_for_timeout(e["sample_ms"] + 150)
        frames = pg.evaluate("window.__rows")
        opened = pg.evaluate(REST)
        check(opened["acts"] is not None, "%s: the actions open" % label)
        if opened["acts"] is None:
            continue
        row = opened["n"]["top"] - opened["t"]["bottom"] if info["hasNext"] else None
        if info["hasNext"]:
            gained = row - (before["n"]["top"] - before["t"]["bottom"])
            check(e["row_min"] <= gained <= e["row_max"], "%s: the message gains a compact row of its own (%.1f px)" % (label, gained))
            check(all(b["bottom"] <= opened["n"]["top"] - e["clearance"] for b in opened["buttons"]), "%s: the actions do not overlap the next message (%s vs %.1f)" % (label, [round(b["bottom"], 1) for b in opened["buttons"]], opened["n"]["top"]))
            transient = [g for f in frames for g in f["glyphs"] if g and f["n"] is not None and g["bottom"] > f["n"] + 0.5]
            check(not transient, "%s: no glyph overlaps the next message on any frame (%d overlapping)" % (label, len(transient)))
        check(not any(hit(b, opened["status"]) for b in opened["buttons"]), "%s: the actions clear the status bar" % label)
        check(not any(hit(b, opened["pit"]) for b in opened["buttons"]), "%s: the actions clear the drawer and composer" % label)
        for key, what in (("n", "the next message"), ("t", "the tapped message")):
            ok, step, middle = smooth([f[key] for f in frames])
            check(ok, "%s: %s moves smoothly or not at all on open (largest step %.1f px, %d in-between frames)" % (label, what, step, middle))
        if target["scroll_still"]:
            check(abs(opened["s"] - before["s"]) <= e["settle_px"], "%s: the scroll position holds on open (%.1f -> %.1f)" % (label, before["s"], opened["s"]))
            check(abs(opened["t"]["top"] - before["t"]["top"]) <= e["settle_px"], "%s: the tapped message stays put on open" % label)
        if shots:
            pg.screenshot(path=os.path.join(shots, "%s-%s-open.png" % (name.replace(" ", "-"), target["pick"])))
        pg.wait_for_timeout(450)
        settled = pg.evaluate(REST)
        pg.evaluate(SAMPLE, e["sample_ms"])
        if touch:
            pg.touchscreen.tap(x, y)
        else:
            pg.mouse.click(x, y)
        pg.wait_for_timeout(e["sample_ms"] + 150)
        frames = pg.evaluate("window.__rows")
        closed = pg.evaluate(REST)
        check(closed["acts"] is None, "%s: a second tap closes them" % label)
        for key, what in (("n", "the next message"), ("t", "the tapped message")):
            ok, step, middle = smooth([f[key] for f in frames])
            check(ok, "%s: %s moves smoothly or not at all on close (largest step %.1f px, %d in-between frames)" % (label, what, step, middle))
        if info["hasNext"]:
            check(abs((closed["n"]["top"] - closed["t"]["bottom"]) - (before["n"]["top"] - before["t"]["bottom"])) <= e["settle_px"], "%s: closing gives the row back" % label)
        if target["scroll_still"]:
            check(abs(closed["s"] - settled["s"]) <= e["settle_px"], "%s: the scroll position holds on close (%.1f -> %.1f)" % (label, settled["s"], closed["s"]))
        pg.wait_for_timeout(300)
    check(not errors, "%s: no page errors %s" % (name, errors))
    browser.close()


with sync_playwright() as p:
    for setup in fixture["setups"]:
        run(p, setup)

if failures:
    print("msg tap row: FAILED (%d failures)" % len(failures))
    sys.exit(1)
print("msg tap row: ok")
