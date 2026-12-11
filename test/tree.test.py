"""The tree page in real browsers, on the invented fixture. Phone (Chromium and
WebKit, touch) and desktop: no page errors; the command map draws one card per
person, one row per generation, with arrow-tipped strokes, and opens readable;
a touch drag that starts on a card pans the canvas and a tap selects it; Tab
brings the last card to the lens's focus, full size, with a visible ring;
tapping a card opens the person's card, marks it on the map and focuses it;
Escape and a tap outside close it and put focus back on the map; a name in the
card opens that person's card; the title block never covers a card (it goes
away when a pan would put cards under it and returns after Fit); Fit opens the
readable fit and Whole tree shows every card; on a desktop the card sits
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
HEADS, BUTTONS = FIXTURE["head"], FIXTURE["buttons"]
MAGNIFY, FULL = FIXTURE["magnify"], FIXTURE["full"]
PALETTE = json.load(open(sys.argv[3]))["palette"]
SHOWN = {
    "ground": "getComputedStyle(document.body).backgroundColor",
    "ink": "getComputedStyle(document.body).color",
    "accent": "getComputedStyle(document.querySelector('.ordine-root')).backgroundColor",
    "card": "getComputedStyle(document.querySelector('.ordine-lead')).backgroundColor",
    "spouse": "getComputedStyle(document.querySelector('.ordine-spouse')).backgroundColor",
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
    check(k["scale"] >= KEYS["minScale"], f"{name}: the focused card sits at the lens's focus, at least {KEYS['minScale']} of its size ({k['scale']})")
    check(k["width"] >= KEYS["minTap"] and k["height"] >= KEYS["minTap"], f"{name}: the focused card's button is at least {KEYS['minTap']} px ({k})")
    check(k["ring"] >= KEYS["minRing"], f"{name}: its focus ring is at least {KEYS['minRing']} screen px ({k['ring']})")


def mouse_drag(pg, start, by, steps=12):
    pg.mouse.move(*start)
    pg.mouse.down()
    pg.mouse.move(start[0] + by["x"], start[1] + by["y"], steps=steps)
    pg.mouse.up()


HEAD = """(() => {
  const h = document.querySelector('.tree-head'), hr = h.getBoundingClientRect();
  const v = document.querySelector('.ordine-viewport').getBoundingClientRect();
  const seen = [...document.querySelectorAll('.ordine-node')].map(n => n.getBoundingClientRect())
    .map(r => ({ l: Math.max(r.left, v.left), t: Math.max(r.top, v.top), r: Math.min(r.right, v.right), b: Math.min(r.bottom, v.bottom) }))
    .filter(r => r.r > r.l && r.b > r.t);
  const away = getComputedStyle(h).visibility === 'hidden';
  const covered = away ? 0 : seen.filter(r => r.b > hr.top && r.t < hr.bottom && r.r > hr.left && r.l < hr.right).length;
  return { state: away ? 'away' : 'shown', covered };
})()"""

WHOLE = """(() => {
  const v = document.querySelector('.ordine-viewport').getBoundingClientRect();
  return [...document.querySelectorAll('.ordine-node')].every(n => {
    const r = n.getBoundingClientRect();
    return r.left >= v.left - 1 && r.right <= v.right + 1 && r.top >= v.top - 1 && r.bottom <= v.bottom + 1;
  });
})()"""


CUT = """(() => {
  const v = document.querySelector('.ordine-viewport').getBoundingClientRect();
  return [...document.querySelectorAll('.ordine-node')].map(n => n.getBoundingClientRect())
    .filter(r => r.left < v.right && r.right > v.left && r.top < v.bottom && r.bottom > v.top)
    .filter(r => r.left < v.left - 1 || r.right > v.right + 1 || r.top < v.top - 1 || r.bottom > v.bottom + 1)
    .map(r => [Math.round(r.left), Math.round(r.top)]);
})()"""


def press(pg, label):
    pg.get_by_role("button", name=label, exact=True).click()
    pg.wait_for_timeout(400)


def head(pg, name, h):
    def seen(when, want):
        got = pg.evaluate(HEAD)
        check(got["state"] == want and got["covered"] == 0, f"{name}: {when} the title is {want} and covers no card ({got})")
    seen("at rest", h["atRest"])
    r = pg.locator(card(kin(pg, h["card"]))).bounding_box()
    start = (r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
    (touch_drag if h["input"] == "touch" else mouse_drag)(pg, start, h["move"])
    pg.wait_for_timeout(400)
    seen(f"after a {h['input']} move of {h['move']}", h["afterMove"])
    press(pg, BUTTONS["fit"])
    seen("after Fit", h["afterFit"])


def buttons(pg, name, setup):
    rest = pg.evaluate("document.querySelector('.ordine-zoom').textContent")
    b = pg.get_by_role("button", name=BUTTONS["whole"], exact=True)
    box = b.bounding_box()
    bar = pg.evaluate("(() => { const b = document.querySelector('.ordine-bar'), rows = new Set([...b.querySelectorAll('button')].map(n => Math.round(n.getBoundingClientRect().top))); return { rows: rows.size, fits: b.scrollWidth <= b.clientWidth }; })()")
    check(bar == {"rows": 1, "fits": True}, f"{name}: the controls sit on one row ({bar})")
    check(box["width"] >= BUTTONS["minTap"] and box["height"] >= BUTTONS["minTap"], f"{name}: {BUTTONS['whole']} is at least {BUTTONS['minTap']} px ({box})")
    pg.focus(".tree-end > :first-child")
    pg.keyboard.press("Shift+Tab")
    check(pg.evaluate("document.activeElement.getAttribute('aria-label') || document.activeElement.textContent") == BUTTONS["whole"], f"{name}: Tab reaches {BUTTONS['whole']}")
    pg.keyboard.press("Enter")
    pg.wait_for_timeout(400)
    check(pg.evaluate(WHOLE), f"{name}: one press of {BUTTONS['whole']} shows every card inside the panel")
    press(pg, BUTTONS["fit"])
    zoom = pg.evaluate("document.querySelector('.ordine-zoom').textContent")
    check(zoom == rest, f"{name}: Fit opens the readable fit again ({zoom}, at rest {rest})")


def magnify(pg, name, m):
    press(pg, BUTTONS["fit"])
    rest = pg.evaluate("document.querySelector('.ordine-zoom').textContent")
    r = pg.locator(f".ordine-node[data-role='{kin(pg, m['card'])}']").bounding_box()
    at = (r["x"] + r["width"] / 2, r["y"] + r["height"] + 20)
    if m["input"] == "touch":
        pg.touchscreen.tap(*at)
    else:
        pg.mouse.click(*at)
    scale = """n => {
      const node = [...document.querySelectorAll('.ordine-node')].find(c => c.querySelector('.ordine-name').textContent === n);
      const zoom = parseFloat(document.querySelector('.ordine-scene').style.getPropertyValue('--ordine-zoom'));
      return node.getBoundingClientRect().width / (parseFloat(node.style.width) * zoom);
    }"""
    until(pg, f"({scale})({json.dumps(m['card'])}) >= {m['minScale']}", 3000)
    got = pg.evaluate("""n => {
      const node = [...document.querySelectorAll('.ordine-node')].find(c => c.querySelector('.ordine-name').textContent === n);
      const zoom = parseFloat(document.querySelector('.ordine-scene').style.getPropertyValue('--ordine-zoom'));
      return { magnified: document.querySelector('.ordine-viewport').dataset.magnified,
               zoom: document.querySelector('.ordine-zoom').textContent,
               scale: Math.round(node.getBoundingClientRect().width / (parseFloat(node.style.width) * zoom) * 100) / 100 };
    }""", m["card"])
    what = f"{name}: a {m['input']} tap under {m['card']}"
    check(got["magnified"] == "true" and int(got["zoom"][:-1]) >= int(rest[:-1]) * m["zoomAtLeast"], f"{what} magnifies by at least {m['zoomAtLeast']} ({got}, at rest {rest})")
    check(got["scale"] >= m["minScale"], f"{what} shows its family at least {m['minScale']} of the zoom ({got['scale']})")
    pg.keyboard.press("Escape")
    until(pg, "document.querySelector('.ordine-viewport').dataset.magnified === ''", 3000)
    back = pg.evaluate("[document.querySelector('.ordine-viewport').dataset.magnified, document.querySelector('.ordine-zoom').textContent]")
    check(back == ["", rest], f"{name}: Escape returns to the view before ({back})")


def full(pg, name):
    b = pg.locator(".tree-full")
    check(b.get_attribute("aria-label") == FULL["enter"], f"{name}: the full screen button reads {FULL['enter']}")
    b.click()
    until(pg, "document.documentElement.classList.contains('tree-full-on')")
    on = pg.evaluate("[getComputedStyle(document.querySelector('.tree-head')).display, document.querySelector('.tree-full').getAttribute('aria-label')]")
    check(on == ["none", FULL["exit"]], f"{name}: full screen hides the title and the button reads {FULL['exit']} ({on})")
    b.click()
    until(pg, "!document.documentElement.classList.contains('tree-full-on')")
    off = pg.evaluate("getComputedStyle(document.querySelector('.tree-head')).display")
    check(off != "none", f"{name}: a second press brings the title back ({off})")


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
    press(pg, BUTTONS["whole"])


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
        rows = pg.evaluate("new Set([...document.querySelectorAll('.ordine-node')].map(c => parseFloat(c.style.top) + parseFloat(c.style.height) / 2)).size")
        check(rows == setup["rows"], f"{name}: one row per generation ({rows})")
        inside = pg.evaluate("(() => { const v = document.querySelector('.ordine-viewport').getBoundingClientRect(), r = document.querySelector('.ordine-root').getBoundingClientRect(); return r.left >= v.left && r.right <= v.right && r.top >= v.top && r.bottom <= v.bottom; })()")
        check(inside == setup["founderInPanel"], f"{name}: the founder's card is inside the panel at the first paint")
        if setup["uncutAtRest"]:
            cut = pg.evaluate(CUT)
            check(cut == [], f"{name}: at rest no card crosses the panel's edge ({cut})")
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

        for h in (h for h in HEADS if h["setup"] == name):
            head(pg, name, h)

        buttons(pg, name, setup)

        keyboard(pg, name)
        press(pg, BUTTONS["whole"])

        for g in (g for g in GESTURES if g["setup"] == name):
            gesture(pg, name, g)

        for m in (m for m in MAGNIFY if m["setup"] == name):
            magnify(pg, name, m)
        full(pg, name)

        press(pg, BUTTONS["whole"])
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
