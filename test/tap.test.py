import json
import os
import sys
import tempfile
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import Error, sync_playwright

from figchat_kit import HANG_MS, MAIN, Endpoint, shot, still, until

"""A tap on a notification, address by address: cold, over a chat, over another card, over the same card, and through the sign-in. The iPhone loads the address (a true opening), a browser with fig's worker tells the open page."""

bundle = os.path.abspath(sys.argv[1])
shots = os.environ.get("TAP_SHOTS", "")
LANE = "c0ffee02" * 4
SEAT, INDEX = "@" + "5e" * 16, "@" + "1d" * 16
form = lambda n: "@" + ("%02x" % n) * 16
OPEN, SECOND, WORK, OLD, GONE, LOST = ("0a" * 6, "0b" * 6, "0c" * 6, "0d" * 6, "0e" * 6, "0f" * 6)
HOMES = {OPEN: form(1), SECOND: form(2), WORK: form(3), OLD: form(4), GONE: form(5)}
WORD = "7a" * 6
BY = {"figaro": MAIN, "role": {"form": SEAT, "name": "Mill Lead"}}
AT = "2026-01-05T10:00:00Z"


def issue(id, title, kind="QUESTION", **more):
    return {"spec": 1, "id": id, "title": title, "type": kind, "state": "NEW", "priority": "NEXT", "asked": {"by": BY, "at": AT}, "owner": {"form": SEAT, "name": "Mill Lead"}, **({"answerer": "miller"} if kind == "QUESTION" else {}), **more}


def entry(i):
    keep = {k: i[k] for k in ("title", "type", "state", "priority", "answerer") if k in i}
    return {**keep, "form": HOMES[i["id"]], "asked_at": AT, **({"result": i["close"]["result"]} if "close" in i else {})}


said = {("%012x" % n): {"by": {"person": "miller"} if n % 2 else {"figaro": LANE}, "at": AT, "text": ("Word %d. " % n) * 30} for n in range(1, 12)}
said[WORD] = {"by": {"figaro": LANE}, "at": AT, "text": "This is the word that answers you."}
ISSUES = [
    issue(OPEN, "Which way first?"),
    issue(SECOND, "Shall the wheel turn?", state="CLOSED", close={"by": {"person": "miller"}, "result": "DONE", "proof": {"kind": "ANSWER", "value": "Yes", "where": "here"}}),
    issue(WORK, "Grease the wheel", "WORK", comments=said),
    issue(OLD, "An old one, closed long ago", state="CLOSED", close={"by": {"person": "miller"}, "result": "DONE", "proof": {"kind": "ANSWER", "value": "Left", "where": "here"}}),
]
WORLD = {
    "answer": "answer",
    "roles": [
        {"id": SEAT, "name": "Mill Lead", "target": MAIN, "form": {"role-name": "Mill Lead", "target-aria": MAIN, "august-index": INDEX, "chartered": {"seat": "lead"}}},
        {"id": INDEX, "name": "august index Mill Lead", "target": "", "form": {"name": "august index Mill Lead", "august_index": {"spec": 1, "owner": {"form": SEAT, "name": "Mill Lead"}, "issues": {i["id"]: entry(i) for i in ISSUES if i["id"] != OLD}}}},
    ],
    "forms": {HOMES[i["id"]]: {"name": "august " + i["id"], "august": i} for i in ISSUES},
}
world = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False)
json.dump(WORLD, world)
world.close()

endpoints = []
import atexit
atexit.register(lambda: ([d.stop() for d in endpoints], os.unlink(world.name)))

count = [0]


def one(d, id, word="", home=True, search=""):
    count[0] += 1
    asked = id + ("@" + HOMES[id][1:] if home and id in HOMES else "")
    return d.url + "?" + search + "tap=%08x&open=%s%s#/order/local/all/%s/focus/open%s" % (count[0], asked, "&word=" + word if word else "", id, "/" + word if word else "")


def several(d, ids):
    count[0] += 1
    return d.url + "?tap=%08x&open=%s#/order/asked/%s" % (count[0], ",".join(i + ("@" + HOMES[i][1:] if i in HOMES else "") for i in ids), ",".join(ids))


def record(pg, title, what):
    try:
        pg.wait_for_selector(".zr-stage-pane .zr-td-title >> text=%s" % json.dumps(title))
    except Exception:
        raise AssertionError("%s: %r does not stand open at %s: %s" % (what, title, pg.url, pg.locator("body").inner_text()[:600]))
    until(pg, "!new URL(location.href).searchParams.has('tap') && !new URL(location.href).searchParams.has('open')")
    until(pg, "document.querySelector('.zr-stage-pane').getAnimations().length === 0")


def picture(pg, name):
    if shots:
        os.makedirs(shots, exist_ok=True)
        still(pg, 300)
        shot(pg, path=os.path.join(shots, name + ".png"))


def start(p, engine, phone=True, **more):
    browser = getattr(p, engine).launch(**({"args": ["--no-sandbox"]} if engine == "chromium" else {}))
    args = {k: v for k, v in p.devices["iPhone 14"].items() if k != "default_browser_type"} if phone else {"viewport": {"width": 1200, "height": 800}}
    ctx = browser.new_context(**{**args, **more})
    ctx.set_default_timeout(HANG_MS)
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: faults.append(str(e)))
    d = Endpoint(bundle, 12, work=world.name)
    endpoints.append(d)
    return browser, pg, d


faults = []
CHAT = "[data-testid=composer-input]"


def attend(pg, d):
    pg.goto(d.url + "#/gluck/" + MAIN)
    until(pg, "document.querySelector('.fw')?.dataset.link === 'live'")
    pg.wait_for_selector(CHAT)


def go(d, path):
    urllib.request.urlopen(d.base + path).read()


def openings(p, engine):
    browser, pg, d = start(p, engine)
    pg.goto(one(d, OPEN, search="rev=abc&"))
    record(pg, "Which way first?", "cold")
    assert "?rev=abc#" in pg.url, "the rest of the query stays: " + pg.url
    picture(pg, engine + "-record")
    pg.locator("[aria-label='Your answer'] textarea").fill("Half an answ")

    pg.goto(one(d, WORK, WORD))
    record(pg, "Grease the wheel", "over another card")
    pg.wait_for_selector(".zr-td-note[data-here]")
    still(pg, 300)
    seen = pg.evaluate("""() => { const n = document.querySelector('.zr-td-note[data-here]').getBoundingClientRect(), b = document.querySelector('.zr-stage-body').getBoundingClientRect(); return { word: document.querySelector('.zr-td-note[data-here]').textContent, in: n.top >= b.top - 1 && n.top < b.bottom - 20 }; }""")
    assert "the word that answers" in seen["word"] and seen["in"], "the answer opens at the word: %s" % seen
    picture(pg, engine + "-word")
    ways = pg.locator(".com-to-chat[href*=gluck]").evaluate_all("(a) => a.map((n) => [n.textContent, n.getAttribute('href')])")
    assert ways == [["Chat with figaro c0ffe", "#/gluck/" + LANE], ["Chat with Mill Lead", "#/gluck/" + MAIN]], "a way to the chat of who said the word and of who asked: %s" % ways

    pg.goto(one(d, OPEN))
    record(pg, "Which way first?", "back to the first")
    assert pg.locator("[aria-label='Your answer'] textarea").input_value() == "Half an answ", "a half written answer stands over a tap"
    pg.goto(one(d, OPEN))
    record(pg, "Which way first?", "the very same card")
    pg.locator(".com-to-chat[href*=gluck]").first.click()
    pg.wait_for_selector(CHAT)
    assert pg.url.endswith("#/gluck/" + MAIN), pg.url

    pg.locator(CHAT).fill("Half a mess")
    pg.goto(one(d, OPEN))
    record(pg, "Which way first?", "over a chat")
    pg.locator(".com-chats").click()
    pg.wait_for_selector(CHAT)
    assert "#/gluck/" + MAIN in pg.url and pg.locator(CHAT).input_value() == "Half a mess", "the chat he was in and his words: %s" % pg.url

    go(d, "/__session?gone=1")
    pg.goto(one(d, WORK, WORD))
    until(pg, "location.pathname === '/auth/'")
    back = urllib.parse.parse_qs(urllib.parse.urlparse(pg.url).query)["rd"][0]
    assert "#" not in back
    go(d, "/__session?gone=0")
    pg.goto(d.base + back)
    record(pg, "Grease the wheel", "after the sign-in")
    pg.wait_for_selector(".zr-td-note[data-here]")

    pg.goto(d.url + "?tap=1&aria=" + MAIN + "#/local/" + MAIN)
    pg.wait_for_selector(CHAT)
    until(pg, "location.search === '' && location.hash === '#/gluck/" + MAIN + "'")
    browser.close()
    print("ok   %s: one opens its record cold, over a chat, over another card and the same one, and through the sign-in" % engine)


def lists(p, engine, phone):
    browser, pg, d = start(p, engine, phone)
    ids = [OPEN, SECOND, OLD, GONE]
    pg.goto(several(d, ids))
    until(pg, "document.querySelectorAll('.com-asked li').length === 4 && document.querySelectorAll('.com-asked li button').length === 3 && /not found/.test(document.querySelector('.com-asked-none')?.textContent)")
    until(pg, "[...document.querySelectorAll('.com-asked li button')].every((n) => n.children.length === 2)")
    rows = pg.locator(".com-asked li").evaluate_all("(a) => a.map((n) => n.innerText.split('\\n').map((x) => x.trim()).filter(Boolean))")
    assert rows == [["Mill Lead", "Which way first?", "still open"], ["Mill Lead", "Shall the wheel turn?", "answered"], ["Mill Lead", "An old one, closed long ago", "answered"], ["Record " + GONE, "Its form is not found."]], rows
    wide = pg.evaluate("() => { const b = document.querySelector('.com-asked'); return [b.scrollWidth - b.clientWidth, ...[...b.querySelectorAll('button')].map((n) => n.getBoundingClientRect().height)]; }")
    assert wide[0] <= 0 and min(wide[1:]) >= 44, wide
    picture(pg, "%s-list-%s" % (engine, "phone" if phone else "wide"))
    pg.get_by_role("button", name="An old one").click()
    record(pg, "An old one, closed long ago", "from the list")
    pg.go_back()
    pg.wait_for_selector(".com-asked")
    pg.get_by_role("button", name="Which way first?").click()
    record(pg, "Which way first?", "from the list again")
    pg.reload()
    record(pg, "Which way first?", "loaded anew")
    pg.get_by_role("link", name="Back to the 4").click()
    pg.wait_for_selector(".com-asked")
    browser.close()
    print("ok   %s %s: several open a list of exactly those, and back leads to it" % (engine, "phone" if phone else "wide"))


def away(p, engine):
    browser, pg, d = start(p, engine)
    pg.goto(one(d, OLD))
    record(pg, "An old one, closed long ago", "closed long ago, read from its own form")
    for id, words in [(GONE, "Its form is not found."), (LOST, "It is in no list of work any more")]:
        pg.goto(one(d, id))
        pg.wait_for_selector(".com-note >> text=" + words)
        assert id in pg.locator(".com-note").inner_text() and pg.locator(".zr-stage-pane").count() == 0
    picture(pg, engine + "-gone")
    pg.get_by_role("button", name="See everything").click()
    pg.wait_for_selector(".zr-tp-sheet [data-role]")
    browser.close()
    print("ok   %s: a record no list holds opens from its form, and one that is gone says so" % engine)


def lost(p, engine):
    """The phone broke off the callback of the sign-in on 12-31: the page that was open stayed, signed out, and had never heard of the address. Only the edge had, and its cookie brings it back."""
    browser, pg, d = start(p, engine)
    attend(pg, d)
    go(d, "/__session?gone=1&callback=200&breaks=1")
    try:
        pg.goto(one(d, WORK, WORD), wait_until="commit")
        raise AssertionError("the callback was to break off")
    except Error:
        pass
    assert pg.url.endswith("#/gluck/" + MAIN), "the open page stays: " + pg.url
    go(d, "/__drop")
    record(pg, "Grease the wheel", "after a sign-in that broke off")
    pg.wait_for_selector(".zr-td-note[data-here]")
    assert "fig-tap" not in pg.evaluate("document.cookie"), "a tap is opened once"
    landed = d.get("/__session?gone=0")["landings"]
    assert [x["broken"] for x in landed] == [True, False], landed
    pg.reload()
    record(pg, "Grease the wheel", "loaded anew")
    pg.locator(".com-chats").click()
    pg.wait_for_selector(CHAT)
    pg.reload()
    pg.wait_for_selector(CHAT)
    browser.close()
    print("ok   %s: a tap whose sign-in broke off opens its record all the same, once" % engine)


def back_in(p, engine):
    """Signed out, then Reload: Order reads again, at the same record. The Retry that stood here brought the line back and left Order empty."""
    browser, pg, d = start(p, engine)
    pg.goto(one(d, OPEN))
    record(pg, "Which way first?", "before the sign-in ran out")
    go(d, "/__session?gone=1&callback=100")
    go(d, "/__drop")
    pg.wait_for_selector(".fw-signedout")
    assert pg.locator(".fw-signedout button").all_inner_texts() == ["Reload"]
    pg.locator(".fw-signedout button").click()
    record(pg, "Which way first?", "back in")
    browser.close()
    print("ok   %s: signed out, Reload leads through the sign-in back to the same record" % engine)


def drawer(pg):
    pg.locator(".com-chats").click()
    until(pg, "document.querySelectorAll('.zr-pit-knob').length === 1")
    pg.locator(".zr-pit-knob").click()


def told(p):
    browser, pg, d = start(p, "chromium")
    attend(pg, d)
    pg.evaluate("window.__same = true")
    answer = "(to) => new Promise((done) => { const c = new MessageChannel(); c.port1.onmessage = () => done(true); setTimeout(() => done(false), 1500); navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { open: to }, ports: [c.port2] })); })"
    assert pg.evaluate(answer, one(d, OPEN)) is True
    record(pg, "Which way first?", "told by the worker")
    assert pg.evaluate("window.__same") is True, "no load"
    drawer(pg)
    pg.wait_for_selector(".zr-pit[role=dialog] .fw-new-chat")
    assert pg.evaluate(answer, one(d, OPEN)) is True
    pg.wait_for_selector(".zr-pit[role=dialog]", state="detached")
    record(pg, "Which way first?", "told with the drawer open")
    drawer(pg)
    pg.locator(".fw-new-chat").click()
    pg.locator(".fw-new-sheet textarea").fill("Half a first message")
    assert pg.evaluate(answer, one(d, OPEN)) is True
    pg.wait_for_selector(".fw-new-sheet", state="detached")
    record(pg, "Which way first?", "told with the sheet of a new chat open")
    pg.goto(one(d, OPEN))
    record(pg, "Which way first?", "loaded after that")
    drawer(pg)
    pg.locator(".fw-new-chat").click()
    assert pg.locator(".fw-new-sheet textarea").input_value() == "Half a first message", "the words of a new chat stand over a tell and over a load"
    assert pg.evaluate(answer, "https://keel.example/a") is False
    browser.close()
    print("ok   chromium: the open page moves by itself when the worker tells it")


with sync_playwright() as p:
    for engine in os.environ.get("TAP_ENGINES", "chromium webkit").split():
        openings(p, engine)
        lists(p, engine, True)
        lists(p, engine, False)
        away(p, engine)
        lost(p, engine)
        back_in(p, engine)
    told(p)
assert not faults, faults
