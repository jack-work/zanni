"""filo's TV remote surface against a declarative fixture: back()'s order,
key() focusing the real scrubber and marking its event, controls(true), and
which keydowns filo owns. Events are read where they land, before the
document sees them, so the box's capture listener is what marks them."""
import json
import os
import sys

from playwright.sync_api import sync_playwright

FIXTURE = json.load(open(sys.argv[2]))
PAGE = "file://" + os.path.join(os.path.abspath(sys.argv[1]), FIXTURE["page"])
STATE = """() => {
  const box = document.querySelector('.filo'), menu = box.querySelector('.filo-menu');
  const items = [...menu.querySelectorAll('.filo-menu-item')].map(b => b.textContent);
  return {
    help: box.querySelector('.filo-help').hidden ? 'hidden' : 'shown',
    menu: menu.hidden ? 'hidden' : items.some(t => t.includes('Keyboard shortcuts')) ? 'root' : 'sub',
    tvFocus: box.classList.contains('filo-tv-focus'),
    focusInside: box.contains(document.activeElement),
    focus: document.activeElement,
    event: window.lastKey || null,
    returned: window.lastReturn,
  };
}"""
SETUP = """() => {
  window.lastKey = null;
  const seen = e => ({ filoRemote: !!e.filoRemote, filoOwned: !!e.filoOwned, on: e.target === document.body ? 'body' : e.target.classList.contains('filo-track') ? 'filo-track' : e.target.tagName });
  document.querySelector('.filo-track').addEventListener('keydown', e => { window.lastKey = seen(e); });
  document.body.addEventListener('keydown', e => { if (e.target === document.body) window.lastKey = seen(e); });
}"""

failures = []
with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox"])
    for row in FIXTURE["rows"]:
        pg = b.new_page(viewport={"width": 1000, "height": 700})
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(PAGE)
        pg.wait_for_function("window.player && document.getElementById('media').readyState >= 1")
        pg.evaluate(SETUP)
        bad = []
        for i, s in enumerate(row["steps"]):
            if "call" in s:
                pg.evaluate("([n, a]) => { window.lastReturn = player[n](...a); }", [s["call"], s.get("args", [])])
            elif "click" in s:
                pg.evaluate("sel => document.querySelector(sel).click()", s["click"])
            elif "clickItem" in s:
                pg.evaluate("t => [...document.querySelectorAll('.filo-menu-item')].find(b => b.textContent.includes(t)).click()", s["clickItem"])
            elif "blur" in s:
                pg.evaluate("() => { document.activeElement && document.activeElement.blur(); }")
            elif "dispatch" in s:
                pg.evaluate("([sel, k]) => document.querySelector(sel).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))",
                            [s["dispatch"]["on"], s["dispatch"]["key"]])
            elif "expect" in s:
                got = pg.evaluate(STATE.replace("focus: document.activeElement,", "focus: null,"))
                for k, v in s["expect"].items():
                    if k == "focus":
                        ok = pg.evaluate("sel => document.activeElement === document.querySelector(sel)", v)
                        if not ok:
                            bad.append(f"step {i + 1}: focus is not on {v}")
                    elif got[k] != v:
                        bad.append(f"step {i + 1}: {k} is {got[k]!r}, want {v!r}")
        if errors:
            bad.append(f"page errors {errors}")
        print(("ok   " if not bad else "FAIL ") + row["name"] + ("" if not bad else ": " + "; ".join(bad)))
        if bad:
            failures.append(row["name"])
        pg.close()
    b.close()
if failures:
    print(f"filo remote: FAILED ({len(failures)} failures)")
    sys.exit(1)
print("filo remote: ok")
