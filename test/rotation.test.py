import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import FAKE_VISUAL_VIEWPORT, HANG_MS, MAIN, Door, until

bundle = os.path.abspath(sys.argv[1])
fx = json.load(open(sys.argv[2]))

doors = []
import atexit
atexit.register(lambda: [d.stop() for d in doors])

STANDALONE = """() => { const inner = [];
  for (const sheet of document.styleSheets) for (const rule of sheet.cssRules) if (rule instanceof CSSMediaRule && rule.conditionText.includes('display-mode: standalone')) for (const r of rule.cssRules) inner.push(r.cssText);
  const s = new CSSStyleSheet(); s.replaceSync(inner.join('\\n')); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; return inner.length; }"""

GEO = """() => {
  const r = (s) => { const n = document.querySelector(s); if (!n) return null; const b = n.getBoundingClientRect(); return { t: b.top, b: b.bottom, l: b.left, r: b.right }; };
  const input = document.querySelector('.zr-input').getBoundingClientRect();
  const hit = document.elementFromPoint(input.left + input.width / 2, input.top + input.height / 2);
  return { wide: innerWidth, view: innerHeight, shell: r('.zr-shell'), status: r('.fw-status'), glyph: r('.fw-status-glyph'), input: r('.zr-input'),
    tappable: !!hit && (hit === document.querySelector('.zr-input') || document.querySelector('.zr-input').contains(hit)),
    scroll: [scrollX, scrollY, document.documentElement.scrollTop, document.body.scrollTop],
    keyboard: document.documentElement.hasAttribute('data-keyboard') };
}"""


def check(row, at, g, safe, clear):
    where = "%s, %s" % (row["name"], at)
    assert abs(g["shell"]["b"] - g["view"]) <= 1, "%s: the shell reaches the bottom of the window: %s" % (where, g)
    assert g["scroll"] == [0, 0, 0, 0], "%s: the page itself is not scrolled: %s" % (where, g)
    assert not g["keyboard"], "%s: no keyboard is open, so none is counted: %s" % (where, g)
    assert g["status"]["t"] == 0, "%s: the top bar starts at the top edge: %s" % (where, g)
    assert g["glyph"]["t"] >= safe["top"], "%s: the top bar's row starts below the status bar: %s" % (where, g)
    assert g["input"]["t"] >= 0 and g["input"]["b"] <= g["view"] - clear, "%s: the composer is whole on screen, clear of the home indicator: %s" % (where, g)
    assert g["input"]["l"] >= safe["left"] and g["input"]["r"] <= g["wide"] - safe["right"], "%s: and clear of the notch: %s" % (where, g)
    assert g["tappable"], "%s: a tap on the composer lands on it: %s" % (where, g)


with sync_playwright() as p:
    engines = {}
    for row in fx["rows"]:
        if row["engine"] not in engines:
            engines[row["engine"]] = getattr(p, row["engine"]).launch()
        b = engines[row["engine"]]
        w, h = fx["phone"]["portrait"]
        if row["engine"] == "webkit":
            phone = dict(p.devices["iPhone 15"])
            phone["viewport"] = {"width": w, "height": h}
            phone["screen"] = {"width": w, "height": h}
            ctx = b.new_context(**phone)
        else:
            ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=3, is_mobile=True, has_touch=True)
        ctx.set_default_timeout(HANG_MS)
        ctx.add_init_script(FAKE_VISUAL_VIEWPORT)
        pg = ctx.new_page()
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        d = Door(bundle, 12)
        doors.append(d)
        pg.goto(d.url + "#/gluck/" + MAIN)
        until(pg, "!!document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'")
        if row["display"] == "standalone":
            assert pg.evaluate(STANDALONE) >= 2, "%s: the home screen rules apply" % row["name"]
        cdp = ctx.new_cdp_session(pg) if row.get("safe") else None
        none = {"top": 0, "bottom": 0, "left": 0, "right": 0}

        def turn(to):
            if row["stale"]:
                pg.evaluate("window.__kb.hold()")
            pg.set_viewport_size({"width": fx["phone"][to][0], "height": fx["phone"][to][1]})
            if cdp:
                cdp.send("Emulation.setSafeAreaInsetsOverride", {"insets": fx["safe"][to]})
            pg.wait_for_timeout(200)
            if row["stale"]:
                pg.evaluate("window.__kb.release()")
            pg.wait_for_timeout(fx["settle_ms"])
            pg.evaluate("Promise.all(document.getAnimations().map(a => a.finished.catch(() => null)))")

        if cdp:
            cdp.send("Emulation.setSafeAreaInsetsOverride", {"insets": fx["safe"]["portrait"]})
            pg.wait_for_timeout(300)
        if row["focus"]:
            pg.locator(row["focus"]).first.focus()
        check(row, "portrait", pg.evaluate(GEO), fx["safe"]["portrait"] if cdp else none, fx["clear"]["portrait"] if cdp else 0)
        turn("landscape")
        check(row, "landscape", pg.evaluate(GEO), fx["safe"]["landscape"] if cdp else none, fx["clear"]["landscape"] if cdp else 0)
        turn("portrait")
        check(row, "portrait again", pg.evaluate(GEO), fx["safe"]["portrait"] if cdp else none, fx["clear"]["portrait"] if cdp else 0)
        assert not errors, "%s: no page errors %s" % (row["name"], errors)
        print("ok  ", row["engine"], row["name"])
        ctx.close()
    for b in engines.values():
        b.close()
print("rotation: ok")
