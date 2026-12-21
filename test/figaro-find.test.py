import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import FAKE_VISUAL_VIEWPORT, HANG_MS, MAIN, Door, admit_shots, reusing, shot, until

bundle = os.path.abspath(sys.argv[1])
fixture = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "figaro-find-touch.json")))
shots = os.environ.get("FIGARO_FIND_SHOTS", "")

doors = []
import atexit
atexit.register(lambda: [d.stop() for d in doors])

failures = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        failures.append(what)


BOX = """(sel) => [...document.querySelectorAll(sel)].map((n) => { const b = n.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), top: b.top, bottom: b.bottom, id: n.dataset.id || n.className }; })"""
VIEW = "() => { const v = window.visualViewport; return { top: v.offsetTop, bottom: v.offsetTop + v.height }; }"
SNAP = "document.querySelector('.zr-pit').dataset.snap"


def run(p, setup):
    e = fixture["expect"]
    name = setup["name"]
    w, h = setup["viewport"]
    if setup["engine"] == "webkit":
        browser = reusing(p.webkit.launch())
        args = dict(p.devices[setup["device"]])
        args["viewport"] = {"width": w, "height": h}
        args["screen"] = {"width": w, "height": h}
    else:
        browser = p.chromium.launch(args=["--no-sandbox"])
        args = {"viewport": {"width": w, "height": h}, "device_scale_factor": setup.get("scale", 1), "is_mobile": True, "has_touch": True}
    ctx = browser.new_context(**args)
    ctx.set_default_timeout(HANG_MS)
    ctx.add_init_script(FAKE_VISUAL_VIEWPORT)
    pg = ctx.new_page()
    errors = []
    pg.shots = 0
    pg.on("pageerror", lambda x: errors.append(str(x)))
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" and "interactive-widget" not in m.text else None)
    d = Door(bundle, 12)
    doors.append(d)
    pg.goto(d.url + "#/gluck/" + MAIN)
    until(pg, "!!document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'")
    pg.evaluate("window.__kb.follow(%d, 0)" % fixture["keyboard"])
    pg.locator(".zr-pit-knob").tap()
    until(pg, SNAP + " === 'half'")
    field = pg.locator(".fw-pit .fw-find-input")
    check(field.count() == 1 and field.is_visible(), "%s: the drawer opens with a visible find field, no shortcut needed" % name)
    pg.evaluate("Promise.all(document.getAnimations().map(a => a.finished.catch(() => null)))")
    pg.wait_for_timeout(300)
    box = pg.evaluate(BOX, ".fw-pit .fw-find-input")[0]
    check(box["h"] >= e["minTarget"], "%s: the find field is at least %d px tall (%s)" % (name, e["minTarget"], box))
    check(box["top"] >= 0 and box["bottom"] <= h, "%s: at half the field is on screen without scrolling (%s, screen %d)" % (name, box, h))
    field.tap()
    until(pg, SNAP + " === '%s'" % e["snapOnFocus"])
    check(True, "%s: tapping the field opens the drawer %s" % (name, e["snapOnFocus"]))
    pg.wait_for_timeout(400)
    box = pg.evaluate(BOX, ".fw-pit .fw-find-input")[0]
    view = pg.evaluate(VIEW)
    check(box["top"] >= view["top"] and box["bottom"] <= view["bottom"], "%s: with the keyboard up the field stays above it (field %s, visible %s)" % (name, box, view))
    pg.keyboard.type(fixture["query"], delay=30)
    settled = "(() => { const s = document.querySelector('.fw-find-note'); const labels = [...document.querySelectorAll('.fw-find-list .zr-pit-row[data-id] .zr-pit-row-label')].map((n) => n.textContent.toLowerCase()); return !!s && s.textContent !== 'Searching' && labels.length >= %d && labels.every((l) => l.includes(%s)); })()"
    until(pg, settled % (e["atLeast"], json.dumps(fixture["query"])))
    rows = pg.evaluate(BOX, ".fw-find-list .zr-pit-row")
    small = [r for r in rows if r["h"] < e["minTarget"]]
    check(not small, "%s: every result row is at least %d px tall (%d rows, small %s)" % (name, e["minTarget"], len(rows), small))
    clear = pg.evaluate(BOX, ".fw-find-clear")
    check(len(clear) == 1 and clear[0]["w"] >= e["minTarget"] and clear[0]["h"] >= e["minTarget"], "%s: the clear button is at least %d px square (%s)" % (name, e["minTarget"], clear))
    if shots:
        os.makedirs(shots, exist_ok=True)
        shot(pg, path=os.path.join(shots, "find-%s-results.png" % setup["engine"]))
    first = pg.locator(".fw-find-list .zr-pit-row[data-id]").first
    target = first.get_attribute("data-id")
    first.tap()
    until(pg, SNAP + " === '%s'" % e["snapAfterTap"])
    until(pg, "new RegExp('/' + %s + '([?]|$)').test(location.hash)" % json.dumps(target))
    check(True, "%s: tapping a result goes to that figaro and closes the drawer" % name)
    errors = admit_shots(pg, errors)
    check(not errors, "%s: no page errors %s" % (name, errors))
    ctx.close()
    browser.close()


with sync_playwright() as p:
    for setup in fixture["setups"]:
        try:
            run(p, setup)
        except Exception as x:
            check(False, "%s: %s" % (setup["name"], str(x).splitlines()[0]))

if failures:
    print("figaro find: FAILED (%d failures)" % len(failures))
    sys.exit(1)
print("figaro find: ok")
