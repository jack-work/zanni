"""The tree page in real browsers, on the invented fixture. Phone (Chromium and
WebKit, touch) and desktop: no page errors; the command map draws one card per
person, one row per generation, with arrow-tipped strokes, and opens readable;
a touch drag that starts on a card pans the canvas and a tap selects it; Tab
brings the last card to the lens's focus, full size, with a visible ring;
tapping a card opens the person's card, marks it on the map and focuses it;
Escape and a tap outside close it and put focus back on the map; a name in the
card opens that person's card; Fit shows every card; on a desktop the card sits
beside the tree; the page opens in its theme's dark scheme and a button switches
to the light one."""
import functools
import http.server
import json
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = sys.argv[1]
FIXTURE = json.load(open(sys.argv[2]))
SETUPS, LOOK, GESTURES, KEYS = FIXTURE["setups"], FIXTURE["look"], FIXTURE["gestures"], FIXTURE["keyboard"]
PALETTE = json.load(open(sys.argv[3]))["palette"]
SHOWN = {
    "ground": "getComputedStyle(document.body).backgroundColor",
    "ink": "getComputedStyle(document.body).color",
    "accent": "getComputedStyle(document.querySelector('.ordine-root')).backgroundColor",
    "card": "getComputedStyle(document.querySelector('.ordine-node:not(.ordine-root)')).backgroundColor",
}


def rgb(hex):
    return "rgb(" + ", ".join(str(int(hex[i:i + 2], 16)) for i in (1, 3, 5)) + ")"


def expected(scheme, button):
    colours = {role: rgb(PALETTE[scheme][name]["$value"]["hex"]) for role, name in LOOK["roles"].items()}
    return {"theme": LOOK["theme"], "scheme": scheme, "button": button, **colours}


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
      const f = document.activeElement;
      return {
        card: card ? card.id : null,
        focus: f ? (f.closest('.ordine-node')?.dataset.role || f.id || null) : null,
        picked: [...document.querySelectorAll('.ordine-node.ordine-picked')].map(e => e.dataset.role),
      };
    }""")


def until(pg, js, ms=5000):
    for _ in range(ms // 50):
        if pg.evaluate(js):
            return True
        pg.wait_for_timeout(50)
    return False


def kin(pg, name):
    return pg.evaluate("""n => [...document.querySelectorAll('.ordine-node')].find(c => c.querySelector('.ordine-name').textContent === n).dataset.role""", name)


def card(id):
    return f".ordine-node[data-role='{id}'] .ordine-pick"


SMALLEST_PICK = """(() => {
  const picks = [...document.querySelectorAll('.ordine-pick')].map(b => b.getBoundingClientRect());
  return { width: Math.round(Math.min(...picks.map(r => r.width))), height: Math.round(Math.min(...picks.map(r => r.height))) };
})()"""

PAN = "(() => { const m = /translate\\(([-\\d.e]+)px, ?([-\\d.e]+)px\\)/.exec(document.querySelector('.ordine-scene').style.transform); return { x: +m[1], y: +m[2] }; })()"


def touch_drag(pg, start, by, steps=12):
    cdp = pg.context.new_cdp_session(pg)
    point = lambda x, y: [{"x": x, "y": y, "id": 1}]
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": point(*start)})
    for i in range(1, steps + 1):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": point(start[0] + by["x"] * i / steps, start[1] + by["y"] * i / steps)})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    cdp.detach()


LAST_PICK = """(() => {
  const picks = [...document.querySelectorAll('.ordine-pick')], last = picks.at(-1), r = last.getBoundingClientRect();
  const v = document.querySelector('.ordine-viewport').getBoundingClientRect();
  const ring = parseFloat(getComputedStyle(last).outlineWidth) * r.width / last.offsetWidth;
  const zoom = parseFloat(document.querySelector('.ordine-scene').style.getPropertyValue('--ordine-zoom'));
  const scale = Math.round(r.width / (last.offsetWidth * zoom) * 100) / 100;
  return { focused: document.activeElement === last, scale, width: Math.round(r.width), height: Math.round(r.height), ring: Math.round(ring * 10) / 10,
    inside: r.left >= v.left && r.right <= v.right && r.top >= v.top && r.bottom <= v.bottom };
})()"""


def keyboard(pg, name):
    last = pg.evaluate("[...document.querySelectorAll('.ordine-pick')].at(-1).closest('.ordine-node').dataset.role")
    pg.focus(".ordine-viewport")
    for _ in range(200):
        pg.keyboard.press("Tab")
        if pg.evaluate(f"document.activeElement?.closest('.ordine-node')?.dataset.role === '{last}' && document.activeElement.classList.contains('ordine-pick')"):
            break
    pg.wait_for_timeout(300)
    k = pg.evaluate(LAST_PICK)
    check(k["focused"] and k["inside"], f"{name}: Tab reaches the last card and brings it into view ({k})")
    check(k["scale"] == 1, f"{name}: the focused card sits at the lens's focus at full size ({k['scale']})")
    check(k["width"] >= KEYS["minTap"] and k["height"] >= KEYS["minTap"], f"{name}: the focused card's button is at least {KEYS['minTap']} px ({k})")
    check(k["ring"] >= KEYS["minRing"], f"{name}: its focus ring is at least {KEYS['minRing']} screen px ({k['ring']})")


def mouse_drag(pg, start, by, steps=12):
    pg.mouse.move(*start)
    pg.mouse.down()
    pg.mouse.move(start[0] + by["x"], start[1] + by["y"], steps=steps)
    pg.mouse.up()


def gesture(pg, name, g):
    target = kin(pg, g["card"])
    r = pg.locator(card(target)).bounding_box()
    start = (r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
    before, hash = pg.evaluate(PAN), pg.evaluate("location.hash")
    (touch_drag if g["input"] == "touch" else mouse_drag)(pg, start, g["move"])
    if g.get("enterAfter"):
        pg.focus(card(target))
        pg.keyboard.press("Enter")
    pg.wait_for_timeout(300)
    after = pg.evaluate(PAN)
    moved = {"x": round(after["x"] - before["x"]), "y": round(after["y"] - before["y"])}
    want = g["move"] if g["pans"] else {"x": 0, "y": 0}
    what = f"{name}: a {g['input']} move of {g['move']} from {g['card']}"
    check(moved == want, f"{what} pans the canvas by {want} ({moved})")
    picked = pg.evaluate("location.hash") == f"#{target}"
    check(picked == g["selects"], f"{what}{' then Enter' if g.get('enterAfter') else ''} {'selects' if g['selects'] else 'does not select'} it ({pg.evaluate('location.hash')})")
    if picked:
        pg.keyboard.press("Escape")
        until(pg, f"location.hash === '#t-{target}'")
    pg.locator(".ordine-tools > button").last.click()
    pg.wait_for_timeout(300)


with sync_playwright() as p:
    for setup in SETUPS:
        name, touch = setup["name"], setup["touch"]
        engine = getattr(p, setup["engine"])
        opts = {"viewport": setup["viewport"]}
        if touch:
            opts.update({"is_mobile": True, "has_touch": True, "device_scale_factor": 2})
        b = engine.launch()
        pg = b.new_page(**opts)
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
        pg.goto(URL)
        pg.wait_for_load_state("networkidle")
        click = (lambda sel: pg.tap(sel)) if touch else (lambda sel: pg.click(sel))

        drawn = pg.evaluate("document.querySelectorAll('.ordine-node').length")
        check(drawn == setup["cards"], f"{name}: the map draws one card per person ({drawn})")
        zoom = pg.evaluate("document.querySelector('.ordine-zoom').textContent")
        check(zoom == setup["zoom"], f"{name}: the first paint opens at {setup['zoom']} ({zoom})")
        rows = pg.evaluate("new Set([...document.querySelectorAll('.ordine-node')].map(c => c.style.top)).size")
        check(rows == setup["rows"], f"{name}: one row per generation ({rows})")
        inside = pg.evaluate("(() => { const v = document.querySelector('.ordine-viewport').getBoundingClientRect(), r = document.querySelector('.ordine-root').getBoundingClientRect(); return r.left >= v.left && r.right <= v.right && r.top >= v.top && r.bottom <= v.bottom; })()")
        check(inside == setup["founderInPanel"], f"{name}: the founder's card is inside the panel at the first paint")
        if setup["minTap"]:
            small = pg.evaluate(SMALLEST_PICK)
            check(small["width"] >= setup["minTap"] and small["height"] >= setup["minTap"], f"{name}: every card's button is at least {setup['minTap']} px at the first paint (smallest {small})")
        tips = pg.evaluate("document.querySelectorAll('.ordine-lines .ordine-tip').length")
        check(tips > 0, f"{name}: strokes end in arrow tips ({tips})")

        shown = "({theme: document.documentElement.dataset.theme, scheme: document.documentElement.dataset.scheme, button: document.querySelector('.tree-scheme').textContent, " + ", ".join(f"{role}: {SHOWN[role]}" for role in LOOK["roles"]) + "})"
        look = lambda: pg.evaluate(shown)
        check(look() == expected(LOOK["scheme"], LOOK["button"]), f"{name}: the page opens in {LOOK['theme']}, {LOOK['scheme']} ({look()})")
        click(".tree-scheme")
        want = expected(LOOK["switched"]["scheme"], LOOK["switched"]["button"])
        until(pg, f"getComputedStyle(document.body).backgroundColor === '{want['ground']}'")
        check(look() == want, f"{name}: the scheme button switches to {want['scheme']} ({look()})")
        click(".tree-scheme")
        until(pg, f"document.documentElement.dataset.scheme === '{LOOK['scheme']}'")

        keyboard(pg, name)
        pg.locator(".ordine-tools > button").last.click()
        pg.wait_for_timeout(300)

        for g in (g for g in GESTURES if g["setup"] == name):
            gesture(pg, name, g)

        pg.locator(".ordine-tools > button").last.click()
        pg.wait_for_timeout(300)
        whole = pg.evaluate("(() => { const v = document.querySelector('.ordine-viewport').getBoundingClientRect(); return [...document.querySelectorAll('.ordine-node')].every(n => { const r = n.getBoundingClientRect(); return r.left >= v.left - 1 && r.right <= v.right + 1; }); })()")
        check(whole, f"{name}: Fit shows every card across the panel")
        mabyn = kin(pg, "Mabyn")
        click(card(mabyn))
        until(pg, f"location.hash === '#{mabyn}'")
        until(pg, f"document.querySelector(\".ordine-node[data-role='{mabyn}']\").classList.contains('ordine-picked')")
        s = state(pg)
        check(s["card"] == mabyn, f"{name}: a card on the map opens the person's card ({s['card']})")
        check(s["focus"] == mabyn, f"{name}: the person's card takes focus ({s['focus']})")
        check(s["picked"] == [mabyn], f"{name}: the card is marked on the map ({s['picked']})")

        pg.keyboard.press("Escape")
        until(pg, f"location.hash === '#t-{mabyn}'")
        until(pg, f"document.activeElement && document.activeElement.closest('.ordine-node')?.dataset.role === '{mabyn}'")
        s = state(pg)
        check(s["card"] is None, f"{name}: Escape closes the card")
        check(s["focus"] == mabyn, f"{name}: focus goes back to the card on the map ({s['focus']})")

        ign, ros = kin(pg, "Ignatius Quillfeather"), kin(pg, "Rosalind Thatch")
        click(card(ign))
        until(pg, f"location.hash === '#{ign}'")
        click(f"#{ign} a[href='#{ros}']")
        until(pg, f"location.hash === '#{ros}'")
        check(state(pg)["card"] == ros, f"{name}: a name in a card opens that person's card")

        box = pg.evaluate(f"(() => {{ const r = document.getElementById('{ros}').getBoundingClientRect(); return {{left: r.left, right: r.right, top: r.top}}; }})()")
        if setup["cardOpens"] == "bottom":
            check(box["left"] <= 1 and box["top"] > opts["viewport"]["height"] * 0.1, f"{name}: the card rises from the bottom ({box})")
            pg.touchscreen.tap(opts["viewport"]["width"] / 2, 20)
        else:
            check(box["left"] > opts["viewport"]["width"] / 2, f"{name}: the card sits beside the tree ({box})")
            pg.mouse.click(8, opts["viewport"]["height"] / 2)
        until(pg, f"location.hash === '#t-{ros}'")
        check(state(pg)["card"] is None, f"{name}: a tap outside the card closes it")

        pg.goto(URL + "#%E0%A4%A")
        pg.wait_for_load_state("networkidle")
        broken = pg.evaluate("document.querySelectorAll('.ordine-node').length")
        check(broken == 20, f"{name}: a hash that is not valid percent-encoding still draws the map ({broken})")
        check(not errors, f"{name}: no page errors {errors}")
        b.close()

server.shutdown()
if failures:
    print(f"tree page: FAILED ({len(failures)} failures)")
    sys.exit(1)
print("tree page: ok")
