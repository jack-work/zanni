#!/usr/bin/env python3
import json
import os
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from playwright.sync_api import sync_playwright
from stack import MAIN, STORE, Stack

CASES = {
    "token-2000": "x" * 2000,
    "url-2000": "https://example.com/" + "a" * 2000,
    "code-token-2000": "`" + "y" * 2000 + "`",
    "unclosed-bold": "**" + "word " * 4000,
    "unclosed-fence": "```\n" + "line\n" * 3000,
    "bidi": "file \u202Egnp.exe\u202C and \u2067rtl\u2069 and \u200F\u05e9\u05dc\u05d5\u05dd plain",
    "controls": "".join(chr(c) for c in range(0, 32) if c not in (10,)) + " tail",
    "zwj": "\U0001F468\u200D\U0001F469\u200D\U0001F467\u200D\U0001F466 " * 300,
    "cjk-wide": "\u6f22\u5b57\u306e\u884c " * 800,
    "lines-10000": "\n".join("row %d" % i for i in range(10000)),
    "table-wide": "| " + " | ".join("col%d" % i for i in range(60)) + " |\n|" + "---|" * 60 + "\n| " + " | ".join("v" * 12 for _ in range(60)) + " |",
    "heading-spaces": "#" + " " * 20000 + "x",
    "brackets": "[" * 20000,
}

PROBE = """() => {
  const sc = document.querySelector('[data-zr-scroll]');
  const last = [...document.querySelectorAll('.nodi-turn')].pop();
  const vw = document.documentElement.clientWidth;
  let wide = 0, widest = 0;
  for (const el of (last ? last.querySelectorAll('*') : [])) {
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1) {
      let p = el.parentElement, clipped = false;
      while (p && p !== sc) { const s = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(s.overflowX) && p.getBoundingClientRect().right <= vw + 1) { clipped = true; break; } p = p.parentElement; }
      if (!clipped) { wide++; widest = Math.max(widest, r.right); }
    }
  }
  return { docW: document.documentElement.scrollWidth, vw, scW: sc.scrollWidth, scCW: sc.clientWidth, wide, widest: Math.round(widest), turnH: last ? last.offsetHeight : 0, state: last && last.dataset.state, long: (window.__long || []).reduce((a, b) => Math.max(a, b), 0), longSum: Math.round((window.__long || []).reduce((a, b) => a + b, 0)) };
}"""

LONG = "() => { window.__long = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: false }); }"


def main():
    bundle, out = sys.argv[1], sys.argv[2]
    engines = sys.argv[3].split(",") if len(sys.argv) > 3 else ["chromium", "webkit"]
    os.makedirs(out, exist_ok=True)
    report = {}
    st = None
    try:
        with sync_playwright() as pw:
            for engine in engines:
                b = getattr(pw, engine).launch()
                for name, text in CASES.items():
                    if st:
                        st.stop()
                    st = Stack(bundle, step=5, store=STORE)
                    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=engine == "chromium", has_touch=True)
                    pg = ctx.new_page()
                    errs = []
                    pg.on("pageerror", lambda e, errs=errs: errs.append(str(e)[:160]))
                    pg.goto(st.url + "#/" + STORE + "/" + MAIN)
                    pg.wait_for_function("() => document.querySelectorAll('.nodi-turn').length >= 3", timeout=20000)
                    if engine == "chromium":
                        pg.evaluate(LONG)
                    req = urllib.request.Request(st.base + "/__reply", data=json.dumps({"text": text, "chunks": 400}).encode(), method="POST")
                    urllib.request.urlopen(req, timeout=5).read()
                    before = pg.evaluate("() => Math.max(...[...document.querySelectorAll('.nodi-turn')].map(t => +t.dataset.turn))")
                    pg.locator(".zr-input").fill("[plain] hostile " + name)
                    pg.locator(".zr-send").click(timeout=5000)
                    try:
                        pg.wait_for_function("(b) => { const t = [...document.querySelectorAll('.nodi-turn')].pop(); return t && +t.dataset.turn > b && t.dataset.state === 'done'; }", arg=before, timeout=60000)
                        settled = True
                    except Exception:
                        settled = False
                    pg.wait_for_timeout(300)
                    r = pg.evaluate(PROBE)
                    r["settled"] = settled
                    r["errors"] = errs
                    pg.screenshot(path=os.path.join(out, "%s-%s.png" % (engine, name)))
                    report["%s/%s" % (engine, name)] = r
                    print(engine, name, json.dumps(r), flush=True)
                    ctx.close()
                b.close()
    finally:
        if st:
            st.stop()
    with open(os.path.join(out, "hostile.json"), "w") as fh:
        json.dump(report, fh, indent=1)


if __name__ == "__main__":
    main()
