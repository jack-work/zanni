"""The tree page in real browsers, on the invented fixture. Phone (Chromium and
WebKit, touch) and desktop: no page errors; tapping a name opens its card,
marks the name and its line in the tree, and focuses the card; Escape and a
tap outside close it and put focus back on the name; a name in the card opens
that person's card; rows are tall enough to tap; on a desktop the card sits
beside the tree, not over it, and below the page's bar, which is order's."""
import functools
import http.server
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = sys.argv[1]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


handler = functools.partial(Quiet, directory=ROOT)
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_address[1]}/"

failures = []


def check(cond, what):
    print(("- " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def state(pg):
    return pg.evaluate("""() => {
      const card = [...document.querySelectorAll('.card')].find(c => getComputedStyle(c).display !== 'none');
      return {
        card: card ? card.id : null,
        focus: document.activeElement ? document.activeElement.id : null,
        sel: [...document.querySelectorAll('.is-sel')].map(e => e.id),
        path: [...document.querySelectorAll('li.kin.on-path > .kin-row > .kin-name:not(.kin-spouse)')].map(e => e.id),
      };
    }""")


def until(pg, js, ms=5000):
    for _ in range(ms // 50):
        if pg.evaluate(js):
            return True
        pg.wait_for_timeout(50)
    return False


def kin(pg, name):
    return pg.evaluate("""n => [...document.querySelectorAll('.kin-name')].find(a => a.textContent === n).getAttribute('href').slice(1)""", name)


PHONE = {"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True, "device_scale_factor": 2}
DESK = {"viewport": {"width": 1440, "height": 900}}

with sync_playwright() as p:
    for engine, name, opts in [(p.chromium, "chromium phone", PHONE), (p.webkit, "webkit phone", PHONE), (p.chromium, "chromium desktop", DESK)]:
        b = engine.launch()
        pg = b.new_page(**opts)
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
        pg.goto(URL)
        pg.wait_for_load_state("networkidle")
        touch = opts.get("has_touch")
        click = (lambda sel: pg.tap(sel)) if touch else (lambda sel: pg.click(sel))

        bar = pg.evaluate("""() => { const b = document.querySelector('header.ord-bar'); if (!b) return null;
          const r = b.getBoundingClientRect(); const t = document.querySelector('.tree');
          return { h: r.height, pos: getComputedStyle(b).position, mark: b.querySelector('.ord-mark')?.textContent,
                   declared: parseFloat(getComputedStyle(t).getPropertyValue('--tree-bar')) }; }""")
        check(bar is not None and bar["pos"] == "sticky" and bar["mark"] == "tree", f"{name}: the page wears order's bar, sticky, marked tree ({bar})")
        check(bar is not None and abs(bar["h"] - bar["declared"]) < 1, f"{name}: --tree-bar matches the bar's height, so a card clears it ({bar})")

        mabyn = kin(pg, "Mabyn")
        drawn = pg.evaluate("[...document.querySelectorAll('[data-node]')].map(g => g.getAttribute('data-node'))")
        check(len(drawn) == 20 and mabyn in drawn, f"{name}: the canvas draws every person once ({len(drawn)})")
        node = pg.locator(f"[data-node='{mabyn}']")
        if touch:
            node.tap()
        else:
            node.click()
        until(pg, f"location.hash === '#{mabyn}'")
        check(pg.evaluate("location.hash") == f"#{mabyn}", f"{name}: a box on the canvas opens that person's card")
        check(until(pg, f"document.querySelector(\"[data-node='{mabyn}']\").classList.contains('og-sel')"), f"{name}: the box is marked on the canvas")
        if touch:
            h = pg.evaluate(f"document.querySelector(\"[data-node='{mabyn}'] rect\").getBoundingClientRect().height")
            check(h >= 44, f"{name}: a box on the canvas is at least 44 px tall ({h:.0f})")
        pg.keyboard.press("Escape")
        until(pg, f"location.hash === '#t-{mabyn}'")
        line = ["t-" + kin(pg, n) for n in ["Ambrose Quillfeather", "Cuthbert Quillfeather", "Tamsin Quillfeather", "Juniper", "Mabyn"]]
        click(f"#t-{mabyn}")
        until(pg, f"document.getElementById('t-{mabyn}').classList.contains('is-sel')")
        s = state(pg)
        check(s["card"] == mabyn, f"{name}: a name opens its card ({s['card']})")
        check(s["focus"] == mabyn, f"{name}: the card takes focus ({s['focus']})")
        check(s["sel"] == [f"t-{mabyn}"], f"{name}: the name is marked in the tree ({s['sel']})")
        check(s["path"] == line, f"{name}: its line to the founder is marked ({s['path']})")
        pg.wait_for_timeout(200)
        top = pg.evaluate(f"document.querySelector(\"[data-node='{mabyn}']\").getBoundingClientRect().top")
        check(bar["h"] <= top <= opts["viewport"]["height"] * 0.3, f"{name}: the person's box on the canvas stays in view above the card ({top:.0f})")

        pg.keyboard.press("Escape")
        until(pg, f"document.activeElement && document.activeElement.id === 't-{mabyn}'")
        s = state(pg)
        check(s["card"] is None, f"{name}: Escape closes the card")
        check(s["focus"] == f"t-{mabyn}", f"{name}: focus goes back to the name ({s['focus']})")

        ign, ros = kin(pg, "Ignatius Quillfeather"), kin(pg, "Rosalind Thatch")
        click(f"#t-{ign}")
        until(pg, f"location.hash === '#{ign}'")
        click(f"#{ign} a[href='#{ros}']")
        until(pg, f"location.hash === '#{ros}'")
        check(state(pg)["card"] == ros, f"{name}: a name in a card opens that person's card")

        box = pg.evaluate(f"(() => {{ const r = document.getElementById('{ros}').getBoundingClientRect(); return {{left: r.left, right: r.right, top: r.top}}; }})()")
        if touch:
            check(box["left"] <= 1 and box["top"] > opts["viewport"]["height"] * 0.1, f"{name}: the card rises from the bottom ({box})")
            pg.touchscreen.tap(opts["viewport"]["width"] / 2, 20)
        else:
            check(box["left"] > opts["viewport"]["width"] / 2, f"{name}: the card sits beside the tree ({box})")
            check(box["top"] >= bar["h"], f"{name}: the card opens below the bar ({box['top']:.0f} >= {bar['h']:.0f})")
            pg.mouse.click(40, opts["viewport"]["height"] - 20)
        until(pg, f"location.hash === '#t-{ros}'")
        check(state(pg)["card"] is None, f"{name}: a tap outside the card closes it")

        if touch:
            short = pg.evaluate("[...document.querySelectorAll('.kin-row')].map(r => r.getBoundingClientRect().height).filter(h => h < 44).length")
            check(short == 0, f"{name}: every row is at least 44 px tall ({short} short)")
        else:
            cols = pg.evaluate("document.querySelectorAll('.tree-gens > li').length")
            check(cols == 5, f"{name}: one column heading per generation ({cols})")
        check(not errors, f"{name}: no page errors {errors}")
        b.close()

server.shutdown()
if failures:
    print(f"tree page: FAILED ({len(failures)} failures)")
    sys.exit(1)
print("tree page: ok")
