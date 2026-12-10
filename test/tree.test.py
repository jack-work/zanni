"""The tree page in real browsers, on the invented fixture. Phone (Chromium and
WebKit, touch) and desktop: no page errors; the layered canvas draws every
person once; tapping a box opens its card, marks the box, keeps it in view
above the card and focuses the card; Escape and a tap outside close it and put
focus back on the box; a name in the card opens that person's card; boxes are
tall enough to tap; on a desktop the card sits beside the tree, not over it,
and below the page's bar, which is order's."""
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
      const focus = document.activeElement;
      return {
        card: card ? card.id : null,
        focus: focus ? (focus.getAttribute('data-node') || focus.id || null) : null,
        sel: [...document.querySelectorAll('[data-node].og-sel')].map(e => e.getAttribute('data-node')),
      };
    }""")


def until(pg, js, ms=5000):
    for _ in range(ms // 50):
        if pg.evaluate(js):
            return True
        pg.wait_for_timeout(50)
    return False


def kin(pg, name):
    return pg.evaluate("""n => [...document.querySelectorAll('[data-node]')].find(g => g.querySelector('.og-label').textContent === n).getAttribute('data-node')""", name)


def box(pg, id):
    return pg.locator(f"[data-node='{id}']")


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
        check(len(drawn) == 20 and len(set(drawn)) == 20, f"{name}: the canvas draws every person once ({len(drawn)})")
        tap = (lambda loc: loc.tap()) if touch else (lambda loc: loc.click())
        tap(box(pg, mabyn))
        until(pg, f"location.hash === '#{mabyn}'")
        until(pg, f"document.querySelector(\"[data-node='{mabyn}']\").classList.contains('og-sel')")
        s = state(pg)
        check(s["card"] == mabyn, f"{name}: a box opens that person's card ({s['card']})")
        check(s["focus"] == mabyn, f"{name}: the card takes focus ({s['focus']})")
        check(s["sel"] == [mabyn], f"{name}: the box is marked on the canvas ({s['sel']})")
        lit = pg.evaluate(f"[...document.querySelectorAll('path[data-edge]')].filter(p => (p.dataset.from === '{mabyn}' || p.dataset.to === '{mabyn}') && p.classList.contains('og-dim')).length")
        check(lit == 0, f"{name}: the lines to the person's parent stay lit ({lit} dimmed)")
        pg.wait_for_timeout(200)
        top = pg.evaluate(f"document.querySelector(\"[data-node='{mabyn}']\").getBoundingClientRect().top")
        check(bar["h"] <= top <= opts["viewport"]["height"] * 0.3, f"{name}: the box stays in view above the card ({top:.0f})")

        pg.keyboard.press("Escape")
        until(pg, f"location.hash === '#t-{mabyn}'")
        until(pg, f"document.activeElement && document.activeElement.getAttribute('data-node') === '{mabyn}'")
        s = state(pg)
        check(s["card"] is None, f"{name}: Escape closes the card")
        check(s["focus"] == mabyn, f"{name}: focus goes back to the box ({s['focus']})")

        ign, ros = kin(pg, "Ignatius Quillfeather"), kin(pg, "Rosalind Thatch")
        tap(box(pg, ign))
        until(pg, f"location.hash === '#{ign}'")
        click(f"#{ign} a[href='#{ros}']")
        until(pg, f"location.hash === '#{ros}'")
        until(pg, f"document.querySelector(\"[data-node='{ros}']\").classList.contains('og-sel')")
        s = state(pg)
        check(s["card"] == ros and s["sel"] == [ros], f"{name}: a name in a card opens that person's card and marks their box ({s})")

        where = pg.evaluate(f"(() => {{ const r = document.getElementById('{ros}').getBoundingClientRect(); return {{left: r.left, right: r.right, top: r.top}}; }})()")
        if touch:
            check(where["left"] <= 1 and where["top"] > opts["viewport"]["height"] * 0.1, f"{name}: the card rises from the bottom ({where})")
            pg.touchscreen.tap(opts["viewport"]["width"] / 2, 20)
        else:
            check(where["left"] > opts["viewport"]["width"] / 2, f"{name}: the card sits beside the tree ({where})")
            check(where["top"] >= bar["h"], f"{name}: the card opens below the bar ({where['top']:.0f} >= {bar['h']:.0f})")
            pg.mouse.click(40, opts["viewport"]["height"] - 20)
        until(pg, f"location.hash === '#t-{ros}'")
        check(state(pg)["card"] is None, f"{name}: a tap outside the card closes it")

        if touch:
            short = pg.evaluate("[...document.querySelectorAll('[data-node] rect')].map(r => r.getBoundingClientRect().height).filter(h => h < 44).length")
            check(short == 0, f"{name}: every box is at least 44 px tall ({short} short)")
        else:
            layers = pg.evaluate("new Set([...document.querySelectorAll('[data-node] rect')].map(r => r.getAttribute('y'))).size")
            check(layers == 5, f"{name}: one layer per generation ({layers})")
        check(not errors, f"{name}: no page errors {errors}")
        b.close()

server.shutdown()
if failures:
    print(f"tree page: FAILED ({len(failures)} failures)")
    sys.exit(1)
print("tree page: ok")
