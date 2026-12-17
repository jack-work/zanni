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
SPOUSE, ROTATE, FOCUS_CUT = FIXTURE["spouse"], FIXTURE["rotate"], FIXTURE["focusCut"]
GAPS = FIXTURE["gaps"]
FULL, FLICKER, POPUP = FIXTURE["full"], FIXTURE["flicker"], FIXTURE["popup"]
CONTACT = FIXTURE["contact"]
CONTACT_HREF = "https://john.kelliher.info"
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
    check(k["scale"] == 1, f"{name}: the focused card sits at the lens's focus at full size ({k['scale']})")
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
  const away = getComputedStyle(h).opacity === '0';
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
        heads = pg.get_by_role("heading", level=1).count()
        check(heads == 1, f"{name}: {when} the title is still a heading to assistive tech ({heads})")
    seen("at rest", h["atRest"])
    r = pg.locator(card(kin(pg, h["card"]))).bounding_box()
    start = (r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
    (touch_drag if h["input"] == "touch" else mouse_drag)(pg, start, h["move"])
    pg.wait_for_timeout(400)
    seen(f"after a {h['input']} move of {h['move']}", h["afterMove"])
    press(pg, BUTTONS["fit"])
    seen("after Fit", h["afterFit"])


BAR = "(() => { const b = document.querySelector('.ordine-bar'), rows = new Set([...b.querySelectorAll('button')].filter(n => n.getClientRects().length).map(n => Math.round(n.getBoundingClientRect().top))); return { rows: rows.size, fits: b.scrollWidth <= b.clientWidth }; })()"


def buttons(pg, name, setup):
    b = pg.get_by_role("button", name=BUTTONS["whole"], exact=True)
    box = b.bounding_box()
    shows = BUTTONS["shows"]["phone" if setup["touch"] else "desktop"]
    check(b.inner_text() == shows, f"{name}: the whole-tree button shows {shows!r} ({b.inner_text()!r})")
    check(shows.lower() in BUTTONS["whole"].lower(), f"{name}: its name {BUTTONS['whole']!r} holds the text it shows")
    check(pg.evaluate(BAR) == {"rows": 1, "fits": True}, f"{name}: the controls sit on one row ({pg.evaluate(BAR)})")
    if setup["touch"]:
        for width in BUTTONS["oneRowAt"]:
            pg.set_viewport_size({"width": width, "height": setup["viewport"]["height"]})
            pg.wait_for_timeout(200)
            check(pg.evaluate(BAR) == {"rows": 1, "fits": True}, f"{name}: at {width} px the controls sit on one row ({pg.evaluate(BAR)})")
        pg.set_viewport_size(setup["viewport"])
        pg.wait_for_timeout(200)
    check(box["width"] >= BUTTONS["minTap"] and box["height"] >= BUTTONS["minTap"], f"{name}: {BUTTONS['whole']} is at least {BUTTONS['minTap']} px ({box})")
    pg.focus(".tree-end > :first-child")
    pg.keyboard.press("Shift+Tab")
    check(pg.evaluate("document.activeElement.getAttribute('aria-label') || document.activeElement.textContent") == BUTTONS["whole"], f"{name}: Tab reaches {BUTTONS['whole']}")
    pg.keyboard.press("Enter")
    pg.wait_for_timeout(400)
    check(pg.evaluate(WHOLE), f"{name}: one press of {BUTTONS['whole']} shows every card inside the panel")
    press(pg, BUTTONS["fit"])
    zoom = pg.evaluate("document.querySelector('.ordine-zoom').textContent")
    check(zoom == setup["zoom"], f"{name}: Fit opens the readable fit again ({zoom}, the first paint's {setup['zoom']})")


CLEAR = """(() => {
  const h = document.querySelector('.tree-head'), room = h.offsetParent.getBoundingClientRect();
  const top = room.top + h.offsetTop, bottom = top + h.offsetHeight, left = room.left + h.offsetLeft, right = left + h.offsetWidth;
  return Math.min(...[...document.querySelectorAll('.ordine-node')].map(n => n.getBoundingClientRect())
    .map(r => Math.max(r.top - bottom, top - r.bottom, r.left - right, left - r.right)));
})()"""

OPEN_GROUND = """(() => {
  const v = document.querySelector('.ordine-viewport').getBoundingClientRect();
  for (let y = v.bottom - 140; y > v.top + v.height / 2; y -= 10) for (let x = v.left + 20; x < v.right - 20; x += 10) {
    const e = document.elementFromPoint(x, y);
    if (e && e.closest('.ordine-viewport') && !e.closest('.ordine-node')) return [x, y];
  }
  return null;
})()"""


def flicker(pg, name, f):
    press(pg, BUTTONS["fit"])
    pg.wait_for_timeout(400)
    pg.evaluate("""() => { window.__toggles = { away: 0, shown: 0 }; const h = document.querySelector('.tree-head');
      let was = h.classList.contains('tree-head-away');
      new MutationObserver(() => { const now = h.classList.contains('tree-head-away'); if (now !== was) { window.__toggles[now ? 'away' : 'shown']++; was = now; } })
        .observe(h, { attributes: true, attributeFilter: ['class'] }); }""")
    gap = pg.evaluate(CLEAR)
    moves = [-(gap + FLICKER["overshoot"])]
    for _ in range(FLICKER["times"]):
        moves += [FLICKER["jiggle"], -FLICKER["jiggle"]]
    moves.append(gap + FLICKER["overshoot"] + FLICKER["back"])
    if f["input"] == "wheel":
        pg.mouse.move(*pg.evaluate(OPEN_GROUND))
        for dy in moves:
            pg.mouse.wheel(0, -dy)
            pg.wait_for_timeout(FLICKER["pause"])
    else:
        x, y = pg.evaluate(OPEN_GROUND)
        if f["input"] == "touch":
            cdp = pg.context.new_cdp_session(pg)
            touch = lambda kind, y: cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": 1}] if kind != "touchEnd" else []})
            touch("touchStart", y)
        else:
            pg.mouse.move(x, y)
            pg.mouse.down()
        for dy in moves:
            for k in range(1, 7):
                at = y + dy * k / 6
                touch("touchMove", at) if f["input"] == "touch" else pg.mouse.move(x, at)
            y += dy
            pg.wait_for_timeout(FLICKER["pause"])
        if f["input"] == "touch":
            touch("touchEnd", y)
            cdp.detach()
        else:
            pg.mouse.up()
    pg.wait_for_timeout(600)
    toggles = pg.evaluate("window.__toggles")
    want = {"away": FLICKER["maxAway"], "shown": FLICKER["maxShown"]}
    check(toggles == want, f"{name}: a {f['input']} scroll {moves} past the title and back toggles it once each way ({toggles})")


def setup_touch(pg):
    return pg.evaluate("matchMedia('(pointer: coarse)').matches")


CAMERA = "[document.querySelector('.ordine-scene').style.transform, scrollX, scrollY, document.querySelector('.ordine-viewport').scrollLeft, document.querySelector('.ordine-viewport').scrollTop]"

CUT_CARD = """(whole) => {
  const v = document.querySelector('.ordine-viewport').getBoundingClientRect();
  for (const n of document.querySelectorAll('.ordine-node')) {
    const r = n.querySelector('.ordine-pick').getBoundingClientRect();
    const l = Math.max(r.left, v.left), w = Math.min(r.right, v.right) - l;
    if (r.top > v.top + 150 && r.bottom < v.bottom - 20 && r.right > v.right && w >= 40)
      return { id: n.dataset.role, x: l + w / 2, y: r.top + 20 };
  }
  for (const n of whole ? document.querySelectorAll('.ordine-node') : []) {
    const r = n.querySelector('.ordine-pick').getBoundingClientRect();
    if (r.top > v.top + 150 && r.bottom < v.bottom - 20 && r.left > v.left && r.right < v.right)
      return { id: n.dataset.role, x: r.left + r.width / 2, y: r.top + 20 };
  }
  return null;
}"""


CONTACT_STATE = """(() => { const d = document.querySelector('dialog.tree-contact-dialog'), a = d && d.querySelector('a[href]');
  return { open: !!d && d.open, modal: !!d && d.matches(':modal'), title: d ? document.getElementById(d.getAttribute('aria-labelledby'))?.textContent : null,
           href: a && a.getAttribute('href'), target: a && a.target, rel: a && a.rel, link: a && a.textContent,
           focusInside: !!d && d.contains(document.activeElement) }; })()"""


def contact(pg, name, click, touch):
    sel = ".tree-contact"
    b = pg.get_by_role("button", name=CONTACT["button"], exact=True)
    box = b.bounding_box()
    check(box["width"] >= BUTTONS["minTap"] and box["height"] >= BUTTONS["minTap"], f"{name}: the {CONTACT['button']} button is at least {BUTTONS['minTap']} px ({box})")
    check(pg.evaluate("document.querySelector('.tree-contact').closest('.ordine-bar') !== null"), f"{name}: {CONTACT['button']} sits in the bar, not on the map")
    for how in CONTACT["closes"]:
        before = pg.evaluate("location.hash")
        click(sel)
        until(pg, "document.querySelector('dialog.tree-contact-dialog')?.open === true")
        s = pg.evaluate(CONTACT_STATE)
        want = {"open": True, "modal": True, "title": CONTACT["title"], "href": CONTACT_HREF, "target": CONTACT["target"], "rel": CONTACT["rel"], "link": CONTACT["link"], "focusInside": True}
        check(s == want, f"{name}: {CONTACT['button']} opens the modal with the link ({s})")
        if how == "Escape":
            pg.keyboard.press("Escape")
        elif how == "backdrop":
            (pg.touchscreen.tap(6, 6) if touch else pg.mouse.click(6, 6))
        else:
            click(".tree-contact-dialog .tree-contact-close")
        until(pg, "document.querySelector('dialog.tree-contact-dialog').open === false")
        until(pg, "document.activeElement?.classList.contains('tree-contact') === true")
        check(pg.evaluate("location.hash") == before, f"{name}: closing by {how} leaves the hash as it was")


def popup(pg, name, click):
    press(pg, BUTTONS["fit"])
    if POPUP["scroll"]:
        mouse_drag(pg, pg.evaluate(OPEN_GROUND), {"x": 0, "y": -POPUP["scroll"]})
    size = pg.viewport_size
    pg.set_viewport_size({"width": size["width"], "height": size["height"] - POPUP["bar"]})
    pg.wait_for_timeout(400)
    cut = pg.evaluate(CUT_CARD, True)
    check(cut is not None, f"{name}: a card to tap ({cut})")
    if cut is None:
        pg.set_viewport_size(size)
        return
    one = cut["id"]
    before = pg.evaluate(CAMERA)
    if setup_touch(pg):
        pg.touchscreen.tap(cut["x"], cut["y"])
    else:
        pg.mouse.click(cut["x"], cut["y"])
    until(pg, f"location.hash === '#{one}'")
    pg.wait_for_timeout(300)
    opened = pg.evaluate(CAMERA)
    other = pg.evaluate(f"document.getElementById('{one}').querySelector('.card-kin a').getAttribute('href').slice(1)")
    click(f"#{one} a[href='#{other}']")
    until(pg, f"location.hash === '#{other}'")
    pg.wait_for_timeout(300)
    moved = pg.evaluate(CAMERA)
    if setup_touch(pg):
        pg.touchscreen.tap(size["width"] / 2, 20)
    else:
        pg.mouse.click(8, (size["height"] - POPUP["bar"]) / 2)
    until(pg, f"location.hash === '#t-{other}'")
    pg.wait_for_timeout(300)
    closed = pg.evaluate(CAMERA)
    pg.set_viewport_size(size)
    pg.wait_for_timeout(400)
    back = pg.evaluate(CAMERA)
    check(opened == before and moved == before and closed == before and back == before, f"{name}: with the URL bar moved, opening a card, a name in it, closing it and the bar moving back leave the map where it was ({before} / {opened} / {moved} / {closed} / {back})")


def focus_cut(pg, name):
    press(pg, BUTTONS["fit"])
    pg.mouse.click(*pg.evaluate(OPEN_GROUND))
    pg.wait_for_timeout(200)
    cut = pg.evaluate("""(() => {
      const v = document.querySelector('.ordine-viewport').getBoundingClientRect();
      for (const n of document.querySelectorAll('.ordine-node')) {
        const r = n.querySelector('.ordine-pick').getBoundingClientRect();
        if (r.top > v.top + 150 && r.bottom < v.bottom - 20 && r.left > v.right) return { id: n.dataset.role };
      }
      return null;
    })()""")
    check(cut is not None, f"{name}: a card beyond the panel's right edge ({cut})")
    if cut is None:
        return
    before = pg.evaluate(CAMERA)
    pg.evaluate(f"document.querySelector(\".ordine-node[data-role='{cut['id']}'] .ordine-pick\").focus()")
    pg.wait_for_timeout(300)
    after = pg.evaluate(CAMERA)
    check(after == before, f"{name}: focusing the button of a card beyond the edge does not scroll the panel or move the map ({before} / {after})")


INSIDE = "(() => { const v = document.querySelector('.ordine-viewport').getBoundingClientRect(), r = document.querySelector('.ordine-root').getBoundingClientRect(); return r.left >= v.left && r.right <= v.right && r.top >= v.top && r.bottom <= v.bottom; })()"


CENTRED = "(() => { const v = document.querySelector('.ordine-viewport').getBoundingClientRect(), r = document.querySelector('.ordine-root').getBoundingClientRect(); return Math.abs((r.left + r.right) / 2 - (v.left + v.right) / 2) < 2; })()"


def rotate(pg, name, setup):
    size = pg.viewport_size
    pg.set_viewport_size({"width": size["height"], "height": size["width"]})
    pg.wait_for_timeout(400)
    turned = pg.evaluate(INSIDE) and pg.evaluate(CENTRED)
    pg.set_viewport_size(size)
    pg.wait_for_timeout(400)
    back = [pg.evaluate("document.querySelector('.ordine-zoom').textContent"), pg.evaluate(INSIDE)]
    check(turned and back == [setup["zoom"], True], f"{name}: turned to {size['height']}x{size['width']} and back, the map refits: the founder in the panel both ways and centred across the turned panel, the first paint's {setup['zoom']} again ({turned}, {back})")


def full(pg, name):
    b = pg.locator(".tree-full")
    check(b.get_attribute("aria-label") == FULL["enter"], f"{name}: the full screen button reads {FULL['enter']}")
    b.click()
    until(pg, "document.documentElement.classList.contains('tree-full-on')")
    on = pg.evaluate("[getComputedStyle(document.querySelector('.tree-head')).display, document.querySelector('.tree-full').getAttribute('aria-label')]")
    check(on == ["none", FULL["exit"]], f"{name}: full screen hides the title and the button reads {FULL['exit']} ({on})")
    if name in FULL["escape"]:
        native = pg.evaluate("document.fullscreenEnabled")
        b.click()
        until(pg, "!document.documentElement.classList.contains('tree-full-on')")
        b.focus()
        pg.keyboard.press("Enter")
        until(pg, "document.documentElement.classList.contains('tree-full-on')")
        pg.keyboard.press("Escape")
        until(pg, "!document.documentElement.classList.contains('tree-full-on')", 1000)
        off = pg.evaluate("[getComputedStyle(document.querySelector('.tree-head')).display, document.activeElement?.classList.contains('tree-full')]")
        check(off[0] != "none" and off[1] and not native, f"{name}: without the Fullscreen API, entered by keyboard, Escape leaves full screen, brings the title back and keeps focus on the button ({off}, fullscreenEnabled {native})")
        b.click()
        until(pg, "document.documentElement.classList.contains('tree-full-on')")
    b.click()
    until(pg, "!document.documentElement.classList.contains('tree-full-on')")
    off = pg.evaluate("getComputedStyle(document.querySelector('.tree-head')).display")
    check(off != "none", f"{name}: a second press brings the title back ({off})")


def escape_guards(pg, name, click):
    full_on = "document.documentElement.classList.contains('tree-full-on')"
    state = "[document.querySelector('.ordine-scene').style.transform, location.hash, " + full_on + "]"
    pg.evaluate("() => { window.__escape = []; addEventListener('keydown', e => { if (e.key === 'Escape') window.__escape.push(e.defaultPrevented); }); }")
    pg.wait_for_timeout(400)
    before = pg.evaluate(state)
    pg.keyboard.press("Escape")
    pg.wait_for_timeout(300)
    after, prevented = pg.evaluate(state), pg.evaluate("window.__escape")
    check(after == before and prevented == [False] and not after[2], f"{name}: Escape out of full screen with no card open changes nothing and is not taken ({before} / {after}, prevented {prevented})")
    pg.locator(".tree-full").click()
    until(pg, full_on)
    founder = pg.evaluate("document.querySelector('.ordine-root').dataset.role")
    click(".ordine-root .ordine-pick")
    until(pg, f"location.hash === '#{founder}'")
    pg.keyboard.press("Escape")
    until(pg, f"location.hash === '#t-{founder}'", 1000)
    first = pg.evaluate(state)
    pg.keyboard.press("Escape")
    until(pg, "!" + full_on, 1000)
    second = pg.evaluate(full_on)
    check(first[1] == f"#t-{founder}" and first[2] and not second, f"{name}: in full screen with a card open, the first Escape closes the card and keeps full screen, the second leaves it ({first}, then full screen {second})")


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
        asked = []
        pg.on("request", lambda r: asked.append(r.url))
        pg.goto(URL)
        pg.wait_for_load_state("networkidle")
        menu = pg.evaluate("[document.querySelectorAll('meta[name=\\'tree-index\\'], .tree-switch, .tree-failure').length, document.documentElement.hasAttribute('data-tree-readonly')]")
        lists = [u for u in asked if "/trees" in u]
        check(menu == [0, False] and lists == [], f"{name}: a page built without --trees has no tree menu and asks for no tree list ({menu}, {lists})")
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
        for g in GAPS:
            left, right = kin(pg, g["left"]), kin(pg, g["right"])
            space = pg.evaluate(f"""(() => {{
              const a = document.querySelector(".ordine-node[data-role='{left}']"), b = document.querySelector(".ordine-node[data-role='{right}']");
              return parseFloat(b.style.left) - parseFloat(a.style.left) - parseFloat(a.style.width);
            }})()""")
            check(space == g["gap"], f"{name}: {g['left']} and {g['right']} ({g['kin']}) sit {g['gap']} px apart on the sheet ({space})")
        spouse = pg.evaluate("""(() => {
          const s = document.querySelector('.ordine-spouse'), b = document.querySelector('.ordine-lead');
          const cs = getComputedStyle(s), cb = getComputedStyle(b);
          return { width: Math.round(s.offsetWidth / b.offsetWidth * 100) / 100, height: Math.round(s.offsetHeight / b.offsetHeight * 100) / 100,
                   rule: cs.borderTopStyle,
                   ruleColour: cs.borderTopColor === cb.borderTopColor ? 'gold' : cs.borderTopColor === getComputedStyle(document.querySelector('.tree-hint')).color ? 'muted' : 'other' };
        })()""")
        check(spouse == SPOUSE, f"{name}: a married-in person's card is {SPOUSE['width']} of a card, with a {SPOUSE['rule']} rule that is not the gold one ({spouse})")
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

        full(pg, name)
        if name in FULL["escape"]:
            escape_guards(pg, name, click)
        contact(pg, name, click, touch)
        popup(pg, name, click)
        if name in FOCUS_CUT:
            focus_cut(pg, name)
        if name in ROTATE["setups"]:
            rotate(pg, name, setup)
        for f in (f for f in FLICKER["rows"] if f["setup"] == name):
            flicker(pg, name, f)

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
