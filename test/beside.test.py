import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import HANG_MS, MAIN, Endpoint, shot, still, until

bundle = os.path.abspath(sys.argv[1])
shots = os.environ.get("BESIDE_SHOTS", "")
endpoints = []
import atexit
atexit.register(lambda: [d.stop() for d in endpoints])

BOXES = """() => { const box = (s) => { const n = [...document.querySelectorAll(s)].find((x) => x.getClientRects().length); if (!n) return null; const b = n.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); };
  return { list: box('.fw-beside'), status: box('.fw-status'), chat: box('.fw-scroll'), composer: box('.zr-pit-head'), knob: box('.zr-pit-knob'), body: box('.zr-pit-body'), over: document.documentElement.scrollWidth - innerWidth }; }"""
SNAP = "document.querySelector('.zr-pit').dataset.snap"


def picture(pg, name):
    if shots:
        os.makedirs(shots, exist_ok=True)
        still(pg, 300)
        shot(pg, path=os.path.join(shots, name + ".png"))


def start(p, engine, width, height, touch=False, where=None):
    browser = getattr(p, engine).launch(**({"args": ["--no-sandbox"]} if engine == "chromium" else {}))
    ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=touch, **({"is_mobile": touch} if touch else {}))
    ctx.set_default_timeout(HANG_MS)
    pg = ctx.new_page()
    pg.errors = []
    pg.on("pageerror", lambda e: pg.errors.append(str(e)))
    d = Endpoint(bundle, 12)
    endpoints.append(d)
    pg.goto(d.url + ("#/gluck/" + MAIN if where is None else where))
    until(pg, "document.querySelector('.fw')?.dataset.link === 'live'")
    return browser, pg, d


def stands_beside(pg, what, width, height):
    pg.wait_for_selector(".fw-beside :is(button, input)")
    until(pg, "!document.querySelector('.zr-pit-body')")
    still(pg, 200)
    b = pg.evaluate(BOXES)
    assert b["list"] == [0, 0, 300, height], "%s: the list is a column of 300 px over the whole height: %s" % (what, b)
    for part in ("status", "chat", "composer"):
        assert b[part][0] == 300 and b[part][2] == width, "%s: %s stands right of it: %s" % (what, part, b)
    assert b["composer"][3] == height and b["knob"] is None and b["body"] is None and b["over"] <= 0, "%s: below is only the composer: %s" % (what, b)


def alone(pg, what, width):
    pg.wait_for_selector(".fw-beside", state="detached")
    still(pg, 200)
    b = pg.evaluate(BOXES)
    assert b["status"][0] == 0 and b["composer"][0] == 0 and b["composer"][2] == width and b["knob"], "%s: the chat has the whole width and the drawer its knob: %s" % (what, b)


def beside(p, engine):
    for width, height in ((1200, 800), (900, 700)):
        browser, pg, d = start(p, engine, width, height)
        what = "%s %dx%d" % (engine, width, height)
        stands_beside(pg, what, width, height)
        picture(pg, "%s-%d" % (engine, width))
        pg.locator(".zr-input").fill("a word begun")
        box = pg.locator(".zr-pit-head").bounding_box()
        pg.mouse.move(box["x"] + 200, box["y"] + 4)
        pg.mouse.down()
        pg.mouse.move(box["x"] + 200, box["y"] - 300, steps=6)
        pg.mouse.up()
        still(pg, 200)
        assert pg.evaluate(SNAP) == "closed", "%s: the composer can not be drawn up to an empty drawer" % what

        pg.locator(".fw-beside [data-action=settings]").click()
        pg.wait_for_selector(".zr-pit[role=dialog][aria-label=Settings]")
        still(pg, 300)
        b = pg.evaluate(BOXES)
        assert b["body"][0] == 300 and b["list"] == [0, 0, 300, height], "%s: a view opens over the chat, the list stays: %s" % (what, b)
        assert pg.evaluate("!document.querySelector('.fw-beside').closest('[inert]')"), "%s: the list can still be used" % what
        picture(pg, "%s-%d-settings" % (engine, width))
        pg.get_by_role("button", name="Back to").click()
        until(pg, SNAP + " === 'closed'")
        stands_beside(pg, what + " after Back", width, height)
        assert pg.locator(".zr-input").input_value() == "a word begun", "%s: his words are still there" % what

        pg.locator(".fw-beside [data-action=settings]").click()
        pg.wait_for_selector(".zr-pit[role=dialog]")
        pg.keyboard.press("Escape")
        until(pg, SNAP + " === 'closed'")

        assert pg.errors == [], pg.errors
        browser.close()
    print("ok   %s: the list stands beside the chat, a view opens over the chat only" % engine)


def keys(p):
    browser, pg, d = start(p, "chromium", 1200, 800)
    pg.wait_for_selector(".fw-beside :is(button, input)")
    pg.locator(".fw-beside :is(button, input)").first.focus()
    met = ["list"]
    for _ in range(80):
        pg.keyboard.press("Tab")
        met.append(pg.evaluate("(() => { const a = document.activeElement; return !a || a === document.body ? '' : a.closest('.fw-beside') ? 'list' : a.closest('.fw-status') ? 'status' : a.closest('.zr-pit') ? (a.matches('.zr-pit-knob') ? 'knob' : 'composer') : 'chat'; })()"))
        if met[-1] == "composer":
            break
    order = [w for i, w in enumerate(met) if w and (i == 0 or met[i - 1] != w)]
    assert order[0] == "list" and "status" in order and order[-1] == "composer" and "knob" not in order, "Tab goes from the list to the chat to the composer: %s" % order
    browser.close()
    print("ok   chromium: Tab goes list, chat, composer")


def turned(p):
    browser, pg, d = start(p, "webkit", 1180, 820, touch=True)
    stands_beside(pg, "tablet on its side", 1180, 820)
    pg.locator(".zr-input").fill("a word begun")
    pg.evaluate("window.__scroller = document.querySelector('.fw-scroll')")
    pg.set_viewport_size({"width": 820, "height": 1180})
    alone(pg, "tablet upright", 820)
    pg.locator(".zr-pit-knob").tap()
    until(pg, SNAP + " !== 'closed'")
    pg.set_viewport_size({"width": 1180, "height": 820})
    stands_beside(pg, "turned back with the drawer open", 1180, 820)
    assert pg.evaluate("window.__scroller === document.querySelector('.fw-scroll')"), "turning keeps the chat, it is not built anew"
    assert pg.locator(".zr-input").input_value() == "a word begun"
    pg.set_viewport_size({"width": 1180, "height": 430})
    still(pg, 100)
    assert pg.evaluate("!!document.querySelector('.fw-beside')"), "a keyboard that takes height does not take the list away"
    browser.close()
    browser, pg, d = start(p, "webkit", 932, 430, touch=True)
    alone(pg, "a phone on its side", 932)
    browser.close()
    print("ok   webkit: a tablet turned keeps chat and words, a phone on its side has no column")


def order_has_all(p):
    browser, pg, d = start(p, "chromium", 1200, 800)
    pg.wait_for_selector(".fw-beside")
    pg.evaluate("location.hash = '#/order'")
    pg.wait_for_selector(".fw-pane > .com")
    assert pg.locator(".fw-beside").count() == 0 and pg.locator(".fw-pane > .com").bounding_box()["width"] == 1200, "Order keeps the whole width"
    pg.go_back()
    stands_beside(pg, "back from Order", 1200, 800)
    browser.close()
    browser, pg, d = start(p, "chromium", 1200, 800, where="#/")
    pg.wait_for_selector(".fw-beside :is(button, input)")
    assert pg.get_by_text("Choose a chat from the list.").is_visible() and pg.locator(".zr-pit-knob").is_hidden(), "without a chat the list is the way in"
    browser.close()
    print("ok   chromium: Order has the whole width, and without a chat the list is the way in")


with sync_playwright() as p:
    beside(p, "chromium")
    beside(p, "webkit")
    keys(p)
    turned(p)
    order_has_all(p)
