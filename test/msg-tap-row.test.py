import json
import os
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import FAKE_VISUAL_VIEWPORT, HANG_MS, MAIN, Endpoint, MOVING, draft, reusing, still, until

bundle = os.path.abspath(sys.argv[1])
fixture = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "msg-tap-row.json")))
shots = os.environ.get("MSG_TAP_ROW_SHOTS", "")
e = fixture["expect"]

endpoints = []
import atexit
atexit.register(lambda: [d.stop() for d in endpoints])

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

ROW = "[data-probe], .fw-msg-acts, .fw-msg-act"

SAMPLE = """([ms, on]) => {
  window.__rows = [];
  window.__sampled = false;
  window.__longest = 0;
  const moving = %s;
  const longest = () => Math.max(0, ...document.getAnimations().filter((a) => a.effect?.target?.matches(on)).map((a) => a.effect.getComputedTiming().endTime));
  const scroller = document.querySelector('[data-zr-scroll]');
  const top = (sel) => { const n = document.querySelector(sel); return n ? n.getBoundingClientRect().top : null; };
  const box = (n) => { if (!n) return null; const r = n.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
  let start = 0;
  const tick = () => {
    start ||= performance.now();
    window.__longest = Math.max(window.__longest, longest());
    window.__rows.push({
      t: top('[data-probe=t]'), n: top('[data-probe=n]'), s: scroller.scrollTop,
      glyphs: [...document.querySelectorAll('.fw-msg-acts .fw-msg-glyph')].map(box),
    });
    if (performance.now() - start < ms || moving(on).length) requestAnimationFrame(tick);
    else window.__sampled = true;
  };
  requestAnimationFrame(tick);
}""" % MOVING

REST = """() => {
  const box = (n) => { if (!n) return null; const r = n.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
  return {
    t: box(document.querySelector('[data-probe=t]')),
    n: box(document.querySelector('[data-probe=n]')),
    s: document.querySelector('[data-zr-scroll]').scrollTop,
    acts: box(document.querySelector('.fw-msg-acts')),
    gap: (() => { const s = document.querySelector('[data-zr-scroll]'); return s.scrollHeight - s.scrollTop - s.clientHeight; })(),
    buttons: [...document.querySelectorAll('.fw-msg-acts .fw-msg-act')].map(box),
    status: box(document.querySelector('.fw-status')),
    pit: box(document.querySelector('.zr-pit')),
  };
}"""


def hit(a, b):
    return a and b and a["left"] < b["right"] and b["left"] < a["right"] and a["top"] < b["bottom"] and b["top"] < a["bottom"]


def monotone(series, direction):
    vals = [v for v in series if v is not None]
    tol = e["monotone_px"]
    if direction > 0:
        bad = [(a, b) for a, b in zip(vals, vals[1:]) if b < a - tol]
    elif direction < 0:
        bad = [(a, b) for a, b in zip(vals, vals[1:]) if b > a + tol]
    else:
        ups = any(b > a + tol for a, b in zip(vals, vals[1:]))
        downs = any(b < a - tol for a, b in zip(vals, vals[1:]))
        bad = [(0, 0)] if ups and downs else []
    return not bad, len(bad)


def sampled(pg):
    """The frames of a tap, read when its animations are over: a page whose frames come late has not moved yet, however long the clock on the wall has run."""
    until(pg, "window.__sampled", HANG_MS)
    still(pg, 150, ROW)
    return pg.evaluate("[window.__rows, window.__longest]")


GAP = "(() => { const s = document.querySelector('[data-zr-scroll]'); return s.scrollHeight - s.scrollTop - s.clientHeight; })()"
SENT = "[data-sent], .fw-msg-acts, .fw-msg-act"
BELOW = "(() => { const s = document.querySelector('[data-zr-scroll]'), m = document.querySelector('.nodi-said[data-sent]'); return s.scrollHeight - s.scrollTop - m.getBoundingClientRect().bottom > s.clientHeight + 60; })()"
TOP = "document.querySelector('[data-zr-scroll]').scrollTop"


def streaming(pg, d, name, kind, touch):
    sx = fixture["streaming"]
    label = "%s, streaming %s" % (name, kind)
    text = "\n\n".join("Paragraph %d of an invented reply that keeps streaming while the reader looks back, long enough that the message he sent scrolls up under the status bar as the transcript follows the end." % i for i in range(sx["text_paragraphs"]))
    req = urllib.request.Request(d.base + "/__reply", data=json.dumps({"text": text, "chunks": sx["chunks"]}).encode(), method="POST")
    urllib.request.urlopen(req).read()
    said = "[plain] check " + kind
    draft(pg, said)
    pg.locator(".zr-send").click()
    mark = "[...document.querySelectorAll('.nodi-said')].find((n) => n.textContent.includes(%s))" % json.dumps(said)
    until(pg, "!!" + mark + " && !!" + mark + ".closest('.nodi-turn')")
    pg.evaluate("(m) => { for (const n of document.querySelectorAll('[data-sent]')) n.removeAttribute('data-sent'); eval(m).dataset.sent = ''; }", mark)
    mine = pg.locator(".nodi-said[data-sent]")
    def tap():
        b = mine.bounding_box()
        x, y = b["x"] + min(24, b["width"] / 2), b["y"] + min(14, b["height"] / 2)
        if touch:
            pg.touchscreen.tap(x, y)
        else:
            pg.mouse.click(x, y)
    sealed = "document.querySelector('.nodi-said[data-sent]').closest('.nodi-turn').dataset.state !== 'open'"
    if kind == "follow":
        pg.wait_for_timeout(200)
        pg.evaluate("document.querySelector('.nodi-said[data-sent]').focus({ preventScroll: true })")
        pg.keyboard.press("Enter")
        still(pg, 150, SENT)
        check(pg.locator(".fw-msg-acts .fw-msg-act").count() > 0, "%s: the actions open on his message while the reply streams" % label)
        until(pg, "(() => { const m = document.querySelector('.nodi-said[data-sent]').getBoundingClientRect(); return m.bottom < document.querySelector('.fw-status').getBoundingClientRect().bottom + 40; })()", 30000)
        until(pg, sealed, 30000)
        still(pg, 300, SENT)
        gap = pg.evaluate(GAP)
        check(gap <= sx["end_px"], "%s: the transcript still follows the bottom with the actions open (%.1f px from the end)" % (label, gap))
        pg.keyboard.press("Escape")
        still(pg, 400, SENT)
        gap = pg.evaluate(GAP)
        check(pg.locator(".fw-msg-acts").count() == 0 and gap <= sx["end_px"], "%s: and after closing them (%.1f px from the end)" % (label, gap))
        return
    until(pg, BELOW, 30000)
    pg.evaluate("""() => {
      const s = document.querySelector('[data-zr-scroll]');
      const m = document.querySelector('.nodi-said[data-sent]');
      const floor = document.querySelector('.zr-pit').getBoundingClientRect().top;
      s.scrollTop += m.getBoundingClientRect().bottom - (floor - 12);
    }""")
    still(pg, 150, SENT)
    if pg.evaluate(GAP) <= 60:
        check(False, "%s: setup: the reader is away from the end before the tap" % label)
        return
    tap()
    if kind == "cancel":
        pg.wait_for_timeout(sx["cancel_ms"])
    else:
        still(pg, 600, SENT)
    before = pg.evaluate(TOP)
    if touch:
        pg.evaluate("(px) => { const s = document.querySelector('[data-zr-scroll]'); s.dispatchEvent(new TouchEvent('touchstart', { bubbles: true })); s.scrollTop -= px; }", sx["wheel_px"])
    else:
        pg.mouse.move(600, 300)
        pg.mouse.wheel(0, -sx["wheel_px"])
    still(pg, 250, SENT)
    after = pg.evaluate(TOP)
    until(pg, sealed, 30000)
    still(pg, 300, SENT)
    end = pg.evaluate(TOP)
    check(after < before - sx["wheel_px"] / 2, "%s: the reader's scroll is taken (%.1f -> %.1f)" % (label, before, after))
    check(abs(end - after) <= sx["hold_px"], "%s: the view never moves again while the reply streams (%.1f -> %.1f)" % (label, after, end))
    pg.keyboard.press("Escape")


def run(p, setup):
    name = setup["name"]
    w, h = setup["viewport"]
    if setup["engine"] == "webkit":
        browser = reusing(p.webkit.launch())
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

    def open_row():
        pg = ctx.new_page()
        pg.errors = []
        pg.on("pageerror", lambda x: pg.errors.append(str(x)))
        d = Endpoint(bundle, fixture["streaming"]["step_ms"])
        endpoints.append(d)
        pg.goto(d.url + "#/gluck/" + MAIN)
        until(pg, "!!document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'")
        until(pg, "document.querySelectorAll('.nodi-prose[data-settled]').length >= 2 && !!document.querySelector('.nodi-said[data-from=\"you\"]')")
        return pg, d

    def close_row(pg, d, label):
        check(not pg.errors, "%s: no page errors %s" % (label, pg.errors))
        pg.close()
        d.stop()

    for target in fixture["targets"]:
        label = "%s, %s" % (name, target["name"])
        pg, d = open_row()
        pg.evaluate("document.fonts.ready.then(() => null)")
        info = pg.evaluate(PICK, target["pick"])
        still(pg, 300, ROW)
        before = pg.evaluate(REST)
        point = pg.locator("[data-probe=t]")
        box = point.bounding_box()
        x, y = box["x"] + min(24, box["width"] / 2), box["y"] + min(14, box["height"] / 2)
        pg.evaluate(SAMPLE, [e["sample_ms"], ROW])
        if touch:
            pg.touchscreen.tap(x, y)
        else:
            pg.mouse.click(x, y)
        frames, longest = sampled(pg)
        opened = pg.evaluate(REST)
        check(opened["acts"] is not None, "%s: the actions open" % label)
        if opened["acts"] is None:
            close_row(pg, d, label)
            continue
        check(0 < longest <= e["move_ms_max"], "%s: the row and its actions are there at most %d ms after their first frame, by their own durations (%s ms)" % (label, e["move_ms_max"], longest))
        row = opened["n"]["top"] - opened["t"]["bottom"] if info["hasNext"] else None
        if info["hasNext"]:
            gained = row - (before["n"]["top"] - before["t"]["bottom"])
            check(e["row_min"] <= gained <= e["row_max"], "%s: the message gains a compact row of its own (%.1f px)" % (label, gained))
            check(all(b["bottom"] <= opened["n"]["top"] - e["clearance"] for b in opened["buttons"]), "%s: the actions do not overlap the next message (%s vs %.1f)" % (label, [round(b["bottom"], 1) for b in opened["buttons"]], opened["n"]["top"]))
            transient = [g for f in frames for g in f["glyphs"] if g and f["n"] is not None and g["bottom"] > f["n"] + 0.5]
            check(not transient, "%s: no glyph overlaps the next message on any frame (%d overlapping)" % (label, len(transient)))
        check(not any(hit(b, opened["status"]) for b in opened["buttons"]), "%s: the actions clear the status bar" % label)
        check(not any(hit(b, opened["pit"]) for b in opened["buttons"]), "%s: the actions clear the drawer and composer (buttons end %s, drawer from %.1f, %.1f px from the end)" % (label, [round(b["bottom"], 1) for b in opened["buttons"]], opened["pit"]["top"], opened["gap"]))
        for key, what, way in (("n", "the next message", 1 if target["scroll_still"] else 0), ("t", "the tapped message", 0)):
            ok, bad = monotone([f[key] for f in frames], way)
            check(ok, "%s: %s keeps one direction on open (%d reversals)" % (label, what, bad))
        if target["scroll_still"]:
            check(abs(opened["s"] - before["s"]) <= e["settle_px"], "%s: the scroll position holds on open (%.1f -> %.1f)" % (label, before["s"], opened["s"]))
            check(abs(opened["t"]["top"] - before["t"]["top"]) <= e["settle_px"], "%s: the tapped message stays put on open" % label)
        if shots:
            pg.screenshot(path=os.path.join(shots, "%s-%s-open.png" % (name.replace(" ", "-"), target["pick"])))
        still(pg, 450, ROW)
        settled = pg.evaluate(REST)
        pg.evaluate(SAMPLE, [e["sample_ms"], ROW])
        if touch:
            pg.touchscreen.tap(x, y)
        else:
            pg.mouse.click(x, y)
        frames, longest = sampled(pg)
        closed = pg.evaluate(REST)
        check(closed["acts"] is None, "%s: a second tap closes them" % label)
        check(longest <= e["move_ms_max"], "%s: and the row is gone at most %d ms after its first frame (%s ms)" % (label, e["move_ms_max"], longest))
        for key, what, way in (("n", "the next message", -1 if target["scroll_still"] else 0), ("t", "the tapped message", 0)):
            ok, bad = monotone([f[key] for f in frames], way)
            check(ok, "%s: %s keeps one direction on close (%d reversals)" % (label, what, bad))
        if info["hasNext"]:
            check(abs((closed["n"]["top"] - closed["t"]["bottom"]) - (before["n"]["top"] - before["t"]["bottom"])) <= e["settle_px"], "%s: closing gives the row back" % label)
        if target["scroll_still"]:
            check(abs(closed["s"] - settled["s"]) <= e["settle_px"], "%s: the scroll position holds on close (%.1f -> %.1f)" % (label, settled["s"], closed["s"]))
        pg.wait_for_timeout(300)
        close_row(pg, d, label)
    if setup.get("streaming"):
        for kind in ("follow", "away", "cancel"):
            pg, d = open_row()
            streaming(pg, d, name, kind, touch)
            close_row(pg, d, "%s, streaming %s" % (name, kind))
    ctx.close()
    browser.close()


with sync_playwright() as p:
    for setup in fixture["setups"]:
        run(p, setup)

if failures:
    print("msg tap row: FAILED (%d failures)" % len(failures))
    sys.exit(1)
print("msg tap row: ok")
