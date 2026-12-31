import base64
import json
import os
import struct
import sys
import urllib.request
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import HANG_MS, MAIN, Endpoint, shot, still, until

bundle = os.path.abspath(sys.argv[1])
shots = os.environ.get("PICTURES_SHOTS", "")
endpoints = []
import atexit
atexit.register(lambda: [d.stop() for d in endpoints])


def png(w, h, tone):
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    rows = b"".join(b"\0" + b"".join(bytes(((tone[0] + x // 40 * 9) % 256, (tone[1] + y // 40 * 9) % 256, 255 if (x // 40 + y // 40) % 2 else tone[2])) for x in range(w)) for y in range(h))
    return base64.b64encode(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")).decode()


TALL, WIDE, SMALL = png(390, 1688, (40, 60, 90)), png(800, 450, (120, 40, 40)), png(60, 60, (30, 120, 60))
LINE = "[image: image/png]\n\n"
READ = {"type": "tool", "role": "output", "name": "read", "label": "read", "status": "ok", "tool_call_id": "call_look", "src": [{"lt": 910, "block": 1}, {"lt": 911, "block": 2}], "args": {"path": "/tmp/made/chart.png"}, "output": "[Image: chart.png (image/png, 12.0KB)]", "at": 1}
FAKED = {**READ, "name": "bash", "tool_call_id": "call_bash", "src": [{"lt": 912, "block": 1}]}


def tell(d, said):
    req = urllib.request.Request(d.base + "/__pictures", data=json.dumps({"aria": MAIN, **said}).encode(), method="POST")
    return json.load(urllib.request.urlopen(req))


def world(d):
    said = {"type": "prose", "role": "output", "markdown": "That is the chart.", "at": 1}
    turns = [
        {"id": 24, "lt": 900, "inquiry": LINE * 4 + "Four of them, which is right?", "nodes": [READ, FAKED, said]},
        {"id": 25, "lt": 920, "inquiry": LINE + "One wide one.", "nodes": [READ, said]},
        {"id": 26, "lt": 930, "inquiry": LINE + "One that is gone.", "nodes": [said]},
    ]
    files = {"%s/%d/%d" % (MAIN, 900, n): v for n, v in enumerate((TALL, WIDE, SMALL, TALL))}
    files["%s/920/0" % MAIN] = WIDE
    files["%s/911/0/call_look" % MAIN] = WIDE
    tell(d, {"turns": turns, "files": files})


def start(p, engine, device="iPhone 14", **more):
    browser = getattr(p, engine).launch(**({"args": ["--no-sandbox"]} if engine == "chromium" else {}))
    args = {k: v for k, v in p.devices[device].items() if k != "default_browser_type"} if device else {}
    ctx = browser.new_context(**{**args, **more})
    ctx.set_default_timeout(HANG_MS)
    pg = ctx.new_page()
    pg.errors = []
    pg.on("pageerror", lambda e: pg.errors.append(str(e)))
    d = Endpoint(bundle, 12)
    endpoints.append(d)
    world(d)
    pg.goto(d.url + "#/gluck/" + MAIN)
    until(pg, "document.querySelector('.fw')?.dataset.link === 'live'")
    return browser, ctx, pg, d


def picture(pg, name):
    if shots:
        os.makedirs(shots, exist_ok=True)
        still(pg, 300)
        shot(pg, path=os.path.join(shots, name + ".png"))


FITS = """() => { const v = document.querySelector('.zr-viewer').getBoundingClientRect(), i = document.querySelector('.zr-viewer-room > img').getBoundingClientRect(), r = document.querySelector('.zr-viewer-room').getBoundingClientRect();
  return Math.abs(v.top) < 1 && Math.abs(v.bottom - innerHeight) < 1 && i.width > 0 && i.left >= r.left - 1 && i.right <= r.right + 1 && i.top >= r.top - 1 && i.bottom <= r.bottom + 1
    && [...document.querySelectorAll('.zr-viewer :is(button, a)')].every((b) => { const q = b.getBoundingClientRect(); return q.height >= 44 && q.right <= innerWidth && q.bottom <= innerHeight - 6; }); }"""
BOXES = "() => ['.zr-viewer', '.zr-viewer-room', '.zr-viewer-room > img'].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); })"
THUMBS = ".nodi-turn[data-turn='%d'] .zr-thumb"
WIDE_ONE = ".nodi-turn[data-turn='25'] .nodi-said .zr-thumb"
VIEW = "() => { const i = document.querySelector('.zr-viewer-room > img'); const m = new DOMMatrix(getComputedStyle(i).transform); return { scale: m.a, x: m.e, y: m.f }; }"
HERE = "document.querySelector('.zr-viewer-room')?.dataset.state === 'here'"


def drag(pg, points):
    pg.evaluate("""(points) => { const room = document.querySelector('.zr-viewer-room'); room.setPointerCapture = () => {};
      const fire = (type, id, [x, y]) => room.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
      points.forEach((path, id) => fire('pointerdown', id + 1, path[0]));
      const most = Math.max(...points.map((p) => p.length));
      for (let i = 1; i < most; i++) points.forEach((path, id) => fire('pointermove', id + 1, path[i]));
      points.forEach((path, id) => fire('pointerup', id + 1, path[path.length - 1])); }""", points)


def line(a, b, steps=6):
    return [[a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps] for i in range(steps + 1)]


def the_pictures(p, engine):
    browser, ctx, pg, d = start(p, engine)
    four = pg.locator(THUMBS % 24 + ":not(.zr-work ~ .zr-thumbs *)")
    every = pg.locator(THUMBS % 24)
    every.first.wait_for()
    for i in range(every.count()):
        every.nth(i).scroll_into_view_if_needed()
        until(pg, "document.querySelectorAll(\"%s\")[%d].dataset.state === 'here'" % (THUMBS % 24, i))
    four.first.scroll_into_view_if_needed()
    assert four.count() == 4, "%s: one thumbnail for each line of the daemon: %d" % (engine, four.count())
    said = pg.locator(".nodi-turn[data-turn='24'] .nodi-said").inner_text()
    assert "[image" not in said and "Four of them" in said, "%s: the words stay, the line is gone: %s" % (engine, said)
    assert pg.locator(".nodi-turn[data-turn='24'] .zr-work ~ .zr-thumbs .zr-thumb").count() == 1, "%s: a picture a figaro read stands under its work, and words of another tool that look like one do not" % engine
    assert pg.locator(".nodi-turn[data-turn='25'] .nodi-tool ~ .zr-thumbs .zr-thumb").count() == 1, "%s: also when the picture was all its work" % engine
    asked = tell(d, {})
    assert asked and all(a["size"] == "480" for a in asked), "%s: thumbnails are asked for small: %s" % (engine, asked)
    sizes = four.evaluate_all("all => all.map((n) => { const b = n.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; })")
    high = pg.evaluate("innerHeight")
    assert len({h for _, h in sizes}) == 1 and sizes[0][1] <= 0.4 * high and all(w >= 44 for w, _ in sizes), "%s: one height, at most 40 percent of the screen: %s of %s" % (engine, sizes, high)
    over = pg.evaluate("document.documentElement.scrollWidth - innerWidth")
    assert over <= 0, "%s: a row of pictures does not widen the page: %s" % (engine, over)
    picture(pg, engine + "-1-thumbs")
    gone = pg.locator(THUMBS % 26)
    gone.scroll_into_view_if_needed()
    until(pg, "document.querySelector(\"%s\").dataset.state === 'gone'" % (THUMBS % 26))
    assert gone.is_disabled() and gone.inner_text() == "Your picture", "%s: a picture that is not there says so in a word" % engine
    picture(pg, engine + "-2-gone")

    four.nth(1).scroll_into_view_if_needed()
    still(pg, 200)
    top = pg.evaluate("document.querySelector('[data-zr-scroll]').scrollTop")
    here = pg.url
    four.nth(1).tap()
    until(pg, HERE)
    assert pg.locator(".zr-viewer-count").inner_text() == "2 of 4"
    assert tell(d, {})[-1]["size"] == "", "%s: the viewer shows it whole" % engine
    still(pg, 300)
    picture(pg, engine + "-3-viewer")
    fits = pg.evaluate(FITS)
    assert pg.locator(".zr-viewer a").get_attribute("href").endswith("/900/1"), "%s: Open in a tab leads to this one, whole" % engine
    assert fits, "%s: the picture stands whole in the screen and every button is there for a finger" % engine

    drag(pg, [line([150, 300], [80, 230]), line([240, 390], [310, 460])])
    still(pg, 200)
    near = pg.evaluate(VIEW)
    assert near["scale"] > 1.5, "%s: two fingers make it larger: %s" % (engine, near)
    drag(pg, [line([200, 300], [120, 300])])
    still(pg, 200)
    moved = pg.evaluate(VIEW)
    assert moved["scale"] == near["scale"] and moved["x"] < near["x"] - 20, "%s: near, one finger moves it and leads to no other picture: %s %s" % (engine, near, moved)
    assert pg.locator(".zr-viewer-count").inner_text() == "2 of 4"
    for _ in range(2):
        drag(pg, [[[200, 300], [200, 300]]])
    still(pg, 300)
    assert pg.evaluate(VIEW)["scale"] == 1, "%s: a double tap brings it back" % engine
    pg.wait_for_timeout(350)
    for _ in range(2):
        drag(pg, [[[200, 300], [200, 300]]])
    still(pg, 300)
    assert pg.evaluate(VIEW)["scale"] == 2.5, "%s: and near again" % engine
    drag(pg, [line([150, 200], [190, 290]), line([250, 400], [210, 310])])
    still(pg, 300)
    assert pg.evaluate(VIEW)["scale"] == 1, "%s: pinched smaller than the screen it fits again" % engine

    drag(pg, [line([300, 300], [120, 305])])
    until(pg, HERE + " && document.querySelector('.zr-viewer-count').textContent === '3 of 4'")
    drag(pg, [line([120, 300], [300, 305])])
    until(pg, "document.querySelector('.zr-viewer-count').textContent === '2 of 4'")
    still(pg, 200)
    drag(pg, [line([200, 250], [205, 420])])
    pg.wait_for_selector(".zr-viewer", state="detached")
    assert pg.url == here and pg.evaluate("document.querySelector('[data-zr-scroll]').scrollTop") == top, "%s: swiped down, he stands where he was" % engine
    for way in ("back", "escape", "button"):
        four.nth(3).evaluate("n => n.click()")
        pg.wait_for_selector(".zr-viewer")
        if way == "back":
            pg.go_back()
        elif way == "escape":
            pg.keyboard.press("Escape")
        else:
            pg.get_by_role("button", name="Close the picture").click()
        pg.wait_for_selector(".zr-viewer", state="detached")
        assert pg.url == here and pg.evaluate("document.querySelector('[data-zr-scroll]').scrollTop") == top, "%s: closed by %s, he stands where he was" % (engine, way)
    four.nth(1).evaluate("n => n.click()")
    until(pg, HERE)
    was = pg.viewport_size
    for turned in (was, {"width": was["height"], "height": was["width"]}):
        pg.set_viewport_size(turned)
        for step in ("The one before", "The next one"):
            pg.get_by_role("button", name=step).click()
            until(pg, HERE)
            still(pg, 100)
            assert pg.evaluate(FITS), "%s: %s, tall or wide, stands whole in %s: %s" % (engine, step, turned, pg.evaluate(BOXES))
            if step == "The one before" and turned is was:
                picture(pg, engine + "-4-tall")
    pg.set_viewport_size(was)
    still(pg, 100)
    assert pg.errors == [], "%s: %s" % (engine, pg.errors)
    browser.close()
    print("ok   %s: thumbnails, the viewer, pinch, pan, double tap, swipe, and the way back" % engine)


def nothing_jumps(p):
    browser, ctx, pg, d = start(p, "chromium", device=None, viewport={"width": 1280, "height": 800})
    tell(d, {"wait": 900})
    pg.reload()
    pg.wait_for_selector(WIDE_ONE, state="attached")
    pg.locator(WIDE_ONE).scroll_into_view_if_needed()
    still(pg, 100)
    waiting = pg.evaluate("[document.querySelector(\"%s\").dataset.state, document.querySelector('.nodi-turns').getBoundingClientRect().height]" % (WIDE_ONE))
    until(pg, "document.querySelector(\"%s\").dataset.state === 'here'" % (WIDE_ONE))
    still(pg, 100)
    after = pg.evaluate("document.querySelector('.nodi-turns').getBoundingClientRect().height")
    assert waiting[0] == "waiting" and abs(after - waiting[1]) < 1, "a picture that comes late moves no line: %s then %s" % (waiting, after)
    loads = []
    pg.on("request", lambda r: loads.append(r.url) if "picture-viewer" in r.url else None)
    pg.locator(WIDE_ONE).click()
    until(pg, HERE)
    pg.keyboard.press("ArrowRight")
    pg.mouse.move(640, 300)
    pg.mouse.wheel(0, -300)
    until(pg, "new DOMMatrix(getComputedStyle(document.querySelector('.zr-viewer-room > img')).transform).a > 2")
    with pg.expect_download() as got:
        pg.get_by_role("button", name="Save").click()
    assert got.value.suggested_filename == "picture.png", got.value.suggested_filename
    picture(pg, "wide-viewer")
    pg.keyboard.press("Escape")
    pg.wait_for_selector(".zr-viewer", state="detached")
    assert len(loads) >= 1, "the viewer's code comes with the first tap, not with fig's start"
    browser.close()
    print("ok   chromium wide: no line moves when a picture comes, the wheel, Save")


FILES = "https://files.example.org"
SAID = """The mill from the south, [the wheel](%(f)s/a/wheel%%20one.png) and the same again %(f)s/a/wheel%%20one.png.

![The gate](%(f)s/a/gate.png?v=2)

- a list with ![one](%(f)s/a/small.png)

One that is [not there](%(f)s/a/gone.png), one [elsewhere](https://elsewhere.example.org/x.png), a [paper](%(f)s/a/paper.pdf).""" % {"f": FILES}
LINKED = ".nodi-turn[data-turn='26'] .nodi-prose"


def of_the_file_site(p, engine):
    browser, ctx, pg, d = start(p, engine)
    out = []
    pg.on("request", lambda r: out.append(r.url) if "example.org" in r.url else None)
    prose = {"type": "prose", "role": "output", "markdown": SAID, "at": 1}
    files = {"file/a/wheel%20one.png": WIDE, "file/a/gate.png": TALL, "file/a/small.png": SMALL}
    tell(d, {"turns": [{"id": 26, "lt": 0, "inquiry": "What did you find?", "nodes": [prose]}], "files": files})
    pg.reload()
    pg.locator(LINKED + " a").first.wait_for()
    still(pg, 300)
    assert pg.locator(LINKED + " .zr-thumb").count() == 0 and "!" not in pg.locator(LINKED).inner_text(), "%s: a host that names no file site has links, as before" % engine
    tell(d, {"site": FILES})
    pg.reload()
    pg.locator(LINKED + " .zr-thumb").first.wait_for()
    for i in range(3):
        pg.locator(LINKED + " .zr-thumb").nth(i).scroll_into_view_if_needed()
        until(pg, "document.querySelectorAll(\"%s .zr-thumb\")[%d]?.dataset.state === 'here'" % (LINKED, i))
    pg.locator(LINKED + " a").last.scroll_into_view_if_needed()
    until(pg, "document.querySelectorAll(\"%s .zr-thumb\").length === 3" % LINKED)
    assert pg.locator(LINKED + " a").count() == 7, "%s: every link stays a link, also the one whose picture is not there" % engine
    asked = [a for a in tell(d, {}) if a["at"].startswith("file/")]
    assert sorted({a["at"] for a in asked}) == ["file/a/gate.png", "file/a/gone.png", "file/a/small.png", "file/a/wheel%20one.png"] and all(a["size"] == "480" for a in asked), "%s: the path as it stands, no query, a paper is no picture: %s" % (engine, asked)
    picture(pg, engine + "-5-files")
    pg.locator(LINKED + " .zr-thumb").first.scroll_into_view_if_needed()
    pg.locator(LINKED + " .zr-thumb").first.tap()
    until(pg, HERE)
    assert pg.locator(".zr-viewer-words").inner_text() == "wheel one.png"
    link = pg.get_by_role("link", name="Open the file")
    assert link.get_attribute("href") == FILES + "/a/wheel%20one.png" and pg.locator(".zr-viewer a").count() == 1, "%s: Open the file leads to the site itself" % engine
    picture(pg, engine + "-6-file-viewer")
    pg.keyboard.press("Escape")
    pg.wait_for_selector(".zr-viewer", state="detached")
    assert out == [] and pg.errors == [], "%s: nothing is loaded from another site by itself: %s %s" % (engine, out, pg.errors)
    browser.close()
    print("ok   %s: pictures of the host's file site, and links that stay links" % engine)


with sync_playwright() as p:
    of_the_file_site(p, "chromium")
    of_the_file_site(p, "webkit")
    the_pictures(p, "chromium")
    the_pictures(p, "webkit")
    nothing_jumps(p)
