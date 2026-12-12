"""bacchetta's subtitle picker against a declarative fixture: what each screen
report shows (options, selection, status, visibility) and what a pick sends."""
import json
import os
import sys

from playwright.sync_api import sync_playwright

FIXTURE = json.load(open(sys.argv[2]))
PAGE = "file://" + os.path.join(os.path.abspath(sys.argv[1]), FIXTURE["page"])
SELECT = "document.querySelector('.bacchetta-subtitle-select')"
STATE = f"""() => {{
  const s = {SELECT};
  return {{
    visible: !document.querySelector('.bacchetta-subtitles').hidden,
    disabled: s.disabled,
    options: [...s.options].map(o => o.textContent),
    first: s.options[0] ? s.options[0].textContent : null,
    firstDisabled: s.options[0] ? s.options[0].disabled : null,
    selected: s.selectedIndex,
    value: s.value,
    status: document.querySelector('.bacchetta-subtitle-status').textContent,
    controls: log.filter(e => e[0] === 'bacchetta:control' && e[1].action === 'subtitle').map(e => [e[1].action, e[1].value]),
  }};
}}"""


def cast(pg, name):
    pg.locator("#cast").click()
    pg.locator(".bacchetta-screen", has_text=name).click()


failures = []
with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox"])
    for row in FIXTURE["rows"]:
        pg = b.new_page(viewport={"width": 390, "height": 800}, has_touch=True)
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(PAGE)
        cast(pg, FIXTURE["screen"])
        for s in row["steps"]:
            if "now" in s:
                now = dict(s["now"])
                if now.pop("offers", False):
                    now["subtitles"] = FIXTURE["offers"]
                pg.evaluate("n => remote.setNow(n)", now)
                pg.evaluate("log.length = 0")
            elif "cast" in s:
                cast(pg, s["cast"])
                pg.evaluate("log.length = 0")
            elif "pick" in s:
                pg.locator(".bacchetta-subtitle-select").select_option(s["pick"])
            elif "pickIndex" in s:
                pg.evaluate(f"i => {{ const s = {SELECT}; s.selectedIndex = i; s.dispatchEvent(new Event('change', {{bubbles: true}})); }}", s["pickIndex"])
        got = pg.evaluate(STATE)
        bad = [f"{k} is {got[k]!r}, want {v!r}" for k, v in row["expect"].items() if got[k] != v]
        if errors:
            bad.append(f"page errors {errors}")
        print(("ok   " if not bad else "FAIL ") + row["name"] + ("" if not bad else ": " + "; ".join(bad)))
        if bad:
            failures.append(row["name"])
        pg.close()
    b.close()
if failures:
    print(f"bacchetta subtitles: FAILED ({len(failures)} failures)")
    sys.exit(1)
print("bacchetta subtitles: ok")
