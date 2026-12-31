import hashlib
import json
import os
import re
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import Error, sync_playwright

from figchat_kit import HANG_MS, MAIN, Endpoint, shot, still, until

bundle = os.path.abspath(sys.argv[1])
shots = os.environ.get("NOTIFY_SHOTS", "")
here = os.path.dirname(os.path.abspath(__file__))
FAKE = "https://push.example/send/one"
OWN = hashlib.sha256(FAKE.encode()).hexdigest()[:16]
OTHER = {"id": "beef" * 4, "name": "Firefox on Linux", "site": "fig.example", "on": True}

"""Chromium hands notifications to the desktop over D-Bus: a sandbox has none, so they would vanish, and a real desktop would show the test's to whoever sits there. It keeps them to itself here."""
CHROMIUM = {"args": ["--no-sandbox", "--disable-features=SystemNotifications,NativeNotifications"], "channel": "chromium", "env": {k: v for k, v in os.environ.items() if k != "DBUS_SESSION_BUS_ADDRESS"}}

endpoints = []
import atexit
atexit.register(lambda: [d.stop() for d in endpoints])

FAKE_PUSH = """
(() => {
  const KEPT = "test.push";
  const sub = () => ({
    endpoint: %s,
    toJSON() { return { endpoint: this.endpoint, keys: { p256dh: "x", auth: "y" } }; },
    async unsubscribe() { localStorage.removeItem(KEPT); return true; },
  });
  const fake = {
    async subscribe(o) { window.__subscribed = { visible: o.userVisibleOnly, key: o.applicationServerKey.length }; localStorage.setItem(KEPT, "1"); return sub(); },
    async getSubscription() { return localStorage.getItem(KEPT) ? sub() : null; },
  };
  if (__DIRECT__) Object.defineProperty(window, "Notification", { value: { permission: "default" } });
  const asked = Notification.requestPermission;
  Notification.requestPermission = () => { window.__asked = (window.__asked || 0) + 1; return __DIRECT__ ? Promise.resolve("granted") : asked.call(Notification); };
  if (__DIRECT__) { Object.defineProperty(window, "pushManager", { value: fake }); Object.defineProperty(navigator, "standalone", { value: true }); }
  else Object.assign(PushManager.prototype, fake);
})();
""" % json.dumps(FAKE)

SHOWN = """async () => (await (await navigator.serviceWorker.getRegistration())?.getNotifications() ?? []).map((n) => ({ title: n.title, body: n.body, tag: n.tag }))"""
SCOPES = "async () => (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope)"


def tell(d, said):
    req = urllib.request.Request(d.base + "/__notify", data=json.dumps(said).encode(), method="POST")
    return json.load(urllib.request.urlopen(req))


def attend(pg, d):
    pg.goto(d.url + "#/gluck/" + MAIN)
    until(pg, "!!document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'")


GROUP = "[data-action=setting][data-id=notify]"
SAYS = GROUP + " .zr-pit-row-sub"
LINES = "() => [...document.querySelectorAll('.fw-set .zr-pit-row')].map((n) => [n.dataset.id, Math.round(n.getBoundingClientRect().y)])"


def known(pg):
    until(pg, "localStorage.getItem('fw.notify.here') === 'yes'")


def shut(pg):
    pg.keyboard.press("Escape")
    pg.keyboard.press("Escape")
    pg.wait_for_selector(".zr-pit[role=dialog]", state="detached")
    until(pg, "!document.querySelector('.fw-foot')")


def gear(pg):
    pg.locator(".fw-gear").click()
    pg.wait_for_selector(".zr-pit[role=dialog][aria-label=Settings] .fw-set")


def open_settings(pg):
    pg.locator(".zr-pit-knob").click()
    known(pg)
    gear(pg)


def open_view(pg):
    open_settings(pg)
    pg.locator(GROUP).click()
    pg.wait_for_selector(GROUP + "[aria-expanded=true]")


def says(pg, words):
    until(pg, "document.querySelector(%s).textContent === %s" % (json.dumps(SAYS), json.dumps(words)))


def picture(pg, name):
    if shots:
        os.makedirs(shots, exist_ok=True)
        still(pg, 300)
        shot(pg, path=os.path.join(shots, name + ".png"))


def fits(pg, what):
    still(pg, 200)
    wide = pg.evaluate("""() => { const b = document.querySelector('.zr-pit-body'); return { over: b.scrollWidth - b.clientWidth, low: [...b.querySelectorAll('button, input')].filter((n) => n.getClientRects().length && n.getBoundingClientRect().height < 43.5).map((n) => n.textContent || n.type), past: [...b.querySelectorAll('.fw-notify-night input')].filter((n) => n.getBoundingClientRect().right > b.querySelector('.fw-notify').getBoundingClientRect().right + 0.5).length, cut: [...b.querySelectorAll('.fw-notify .zr-pit-row-label')].filter((n) => n.scrollWidth > n.clientWidth).map((n) => n.textContent) }; }""")
    assert wide["over"] <= 0 and not wide["low"] and not wide["cut"] and not wide["past"], "%s: nothing is cut, wider than the drawer or too low for a finger: %s" % (what, wide)


def start(p, engine, direct=False, device="iPhone 14", size=None, **more):
    browser = getattr(p, engine).launch(**(CHROMIUM if engine == "chromium" else {}))
    args = {k: v for k, v in p.devices[device].items() if k != "default_browser_type"}
    if engine == "chromium":
        args["user_agent"] = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"
    if size:
        args["viewport"] = size
    ctx = browser.new_context(**{**args, **more})
    ctx.set_default_timeout(HANG_MS)
    if direct is not None:
        ctx.add_init_script(FAKE_PUSH.replace("__DIRECT__", "true" if direct else "false"))
    pg = ctx.new_page()
    d = Endpoint(bundle, 12)
    endpoints.append(d)
    return browser, ctx, pg, d


def push(ctx, pg, d, said):
    cdp = ctx.new_cdp_session(pg)
    found = []
    cdp.on("ServiceWorker.workerRegistrationUpdated", lambda e: found.extend(r["registrationId"] for r in e["registrations"] if not r["isDeleted"]))
    cdp.send("ServiceWorker.enable")
    for _ in range(100):
        if found:
            break
        pg.wait_for_timeout(50)
    cdp.send("ServiceWorker.deliverPushMessage", {"origin": d.base, "registrationId": found[-1], "data": said if isinstance(said, str) else json.dumps(said)})
    cdp.detach()


def question(d, tag="@f0#1", title="Which way first?", **more):
    return {"web_push": 8030, "kind": "question", "notification": {"title": title, "body": "Backend Lead asks", "tag": tag, "navigate": d.url + "#/gluck/" + MAIN + ":2"}, **more}


def ring(ctx, pg, d, said, want):
    push(ctx, pg, d, said)
    for _ in range(HANG_MS // 50):
        got = pg.evaluate(SHOWN)
        if want(got):
            return got
        pg.wait_for_timeout(50)
    raise AssertionError("after the push %s the device shows %s" % (said, got))


def tap(ctx, tag):
    return ctx.service_workers[-1].evaluate("""async (tag) => {
      const n = (await self.registration.getNotifications()).find((x) => x.tag === tag);
      self.__opened = [];
      self.clients.openWindow = async (u) => { self.__opened.push(u); };
      const e = new NotificationEvent("notificationclick", { notification: n });
      const waits = [];
      e.waitUntil = (p) => waits.push(p);
      self.dispatchEvent(e);
      await Promise.all(waits);
      return self.__opened;
    }""", tag)


def the_worker(p):
    browser, ctx, pg, d = start(p, "chromium")
    ctx.grant_permissions(["notifications"], origin=d.base)
    attend(pg, d)
    pg.wait_for_timeout(500)
    assert tell(d, {})["calls"] == [] and pg.evaluate(SCOPES) == [] and pg.evaluate("window.__asked") is None, "fig starts without a question, a request or a worker"
    open_view(pg)
    pg.get_by_role("button", name="Turn on").wait_for()
    assert pg.locator(".fw-notify .zr-pit-row").count() == 0, "before the first device there is one sentence and one button"
    assert pg.evaluate(SCOPES) == [] and pg.evaluate("window.__asked") is None, "looking at the place asks nothing"
    says(pg, "Silent here")
    fits(pg, "first look")
    picture(pg, "1-first")
    pg.get_by_role("button", name="Turn on").click()
    pg.get_by_role("button", name="Ring once now").wait_for()
    assert pg.evaluate(SCOPES) == [d.url], "one worker, no wider than /chat/: %s" % pg.evaluate(SCOPES)
    assert pg.evaluate("window.__subscribed") == {"visible": True, "key": 65}
    calls = tell(d, {})["calls"]
    assert calls[-1] == {"method": "POST", "path": "devices", "body": {"name": "Chrome on Android"}}, calls
    assert FAKE not in pg.content() and "push.example" not in pg.content(), "the subscription stands nowhere on the page"
    says(pg, "Rings here")
    picture(pg, "2-on")
    fits(pg, "turned on")
    pg.get_by_role("button", name="Ring once now").click()
    pg.get_by_text("Sent. It should ring").wait_for()
    assert tell(d, {})["calls"][-1] == {"method": "POST", "path": "ring", "body": {"device": OWN}}
    tell(d, {"refuseRing": "Apple did not take it."})
    pg.get_by_role("button", name="Ring once now").click()
    pg.get_by_text("Apple did not take it.").wait_for()

    pg.locator("[data-action=kind][data-id=answer]").click()
    until(pg, "document.querySelector('[data-action=kind][data-id=answer]').getAttribute('aria-pressed') === 'false'")
    pg.locator("[data-action=night]").click()
    pg.get_by_label("From").wait_for()
    pg.get_by_label("From").fill("23:30")
    pg.get_by_label("To", exact=True).focus()
    until(pg, "document.querySelector('.fw-notify-said').textContent === '' && !document.querySelector('[data-action=night]').disabled")
    state = tell(d, {})["state"]
    assert state["night"]["on"] and state["night"]["from"] == "23:30" and "zone" in state["night"], state["night"]
    assert [k["on"] for k in state["kinds"]] == [True, False, True], state["kinds"]
    pg.get_by_label("From").fill("21:15")
    pg.keyboard.press("Escape")
    for _ in range(100):
        if tell(d, {})["state"]["night"]["from"] == "21:15":
            break
        pg.wait_for_timeout(50)
    else:
        raise AssertionError("a time typed and left with Escape is kept")
    tell(d, {"state": {"devices": state["devices"] + [OTHER]}})
    pg.reload()
    until(pg, "document.querySelector('.fw').dataset.link === 'live'")
    open_view(pg)
    pg.get_by_role("button", name="Ring once now").wait_for()
    says(pg, "Rings here, quiet from 21:15")
    fits(pg, "with a night and two devices")
    pg.locator("[data-action=device]").last.scroll_into_view_if_needed()
    picture(pg, "3-night")
    pg.locator("[data-action=device][data-id=%s]" % OTHER["id"]).click()
    until(pg, "document.querySelector('[data-id=%s]').getAttribute('aria-pressed') === 'false'" % OTHER["id"])
    assert tell(d, {})["calls"][-1] == {"method": "POST", "path": "devices/" + OTHER["id"], "body": {"on": False}}
    pg.keyboard.press("Escape")
    pg.keyboard.press("Escape")

    got = ring(ctx, pg, d, question(d), lambda n: len(n) == 1)
    assert got == [{"title": "Which way first?", "body": "Backend Lead asks", "tag": "@f0#1"}], got
    ring(ctx, pg, d, question(d, "@f0#2", "And this one?"), lambda n: len(n) == 2)
    ring(ctx, pg, d, {"away": ["@f0#1"]}, lambda n: [x["tag"] for x in n] == ["@f0#2"])
    ring(ctx, pg, d, question(d, "@f0#3", "A third?", away=["@f0#2"]), lambda n: [x["tag"] for x in n] == ["@f0#3"])
    ring(ctx, pg, d, "not json", lambda n: any(x["title"] == "figaro" for x in n))

    pg.evaluate("window.__same = true")
    assert tap(ctx, "@f0#3") == [], "a page that is open is used, no second one opens"
    until(pg, "location.hash.endsWith(':2')")
    assert pg.evaluate("window.__same") is True, "the tap moves the open page, it does not load it anew"
    assert [x["title"] for x in pg.evaluate(SHOWN)] == ["figaro"], "the tapped one goes away"
    evil = question(d, "@f0#4", "Evil?")
    evil["notification"]["navigate"] = "https://evil.example/chat/"
    ring(ctx, pg, d, evil, lambda n: len(n) == 2)
    before = pg.url
    tap(ctx, "@f0#4")
    until(pg, "location.href.startsWith(%s)" % json.dumps(d.url))
    assert pg.url.startswith(d.url), "a strange address opens fig itself: %s after %s" % (pg.url, before)

    old = open(os.path.join(bundle, "notify-worker.js")).read()
    pg.goto(d.url + "?again#/gluck/" + MAIN)
    until(pg, "document.querySelector('.fw').dataset.link === 'live'")
    tell(d, {"workerText": "self.__second = true;\n" + old})
    pg.reload()
    for _ in range(100):
        if any(w.evaluate("self.__second === true") for w in ctx.service_workers):
            break
        pg.wait_for_timeout(100)
    else:
        raise AssertionError("a new worker takes over after one load of the page")
    until(pg, "navigator.serviceWorker.getRegistration().then((r) => !r.waiting && !r.installing)")
    tell(d, {"workerText": open(os.path.join(here, "..", "web", "worker", "gone.js")).read()})
    pg.reload()
    for _ in range(100):
        if pg.evaluate(SCOPES) == []:
            break
        pg.wait_for_timeout(100)
    else:
        raise AssertionError("the last worker takes itself away after one load of the page")
    until(pg, "document.querySelector('.fw').dataset.link === 'live'")

    tell(d, {"workerText": ""})
    open_view(pg)
    pg.wait_for_selector(".fw-notify")
    pg.evaluate("localStorage.removeItem('test.push')")
    pg.keyboard.press("Escape")
    pg.locator(".fw-gear").click()
    pg.locator(GROUP).click()
    pg.get_by_role("button", name="Turn on").click()
    pg.get_by_role("button", name="Ring once now").wait_for()
    pg.locator("[data-action=device][data-id='%s']" % OWN).click()
    pg.get_by_role("button", name="Turn on").wait_for()
    assert pg.evaluate(SCOPES) == [], "switched off here, the worker is gone too"
    assert tell(d, {})["calls"][-1] == {"method": "DELETE", "path": "devices/" + OWN, "body": {}}
    assert pg.evaluate("localStorage.getItem('test.push')") is None
    browser.close()
    print("ok   chromium: turn on, ring, take away, tap, a new worker, the last worker, switch off")


def behind_order(p):
    browser, ctx, pg, d = start(p, "chromium")
    pg.add_init_script("localStorage.setItem('fw.notify.here', 'yes')")
    attend(pg, d)
    pg.evaluate("location.hash = '#/order'")
    until(pg, "document.querySelectorAll('.zr-pit').length === 2")
    pg.locator(".zr-pit-knob:visible").focus()
    pg.keyboard.press("Enter")
    pg.locator(".fw-gear:visible").click()
    pg.locator(GROUP).click()
    pg.locator(".fw-notify-act:visible").wait_for()
    pg.wait_for_timeout(500)
    calls = tell(d, {})["calls"]
    assert len(calls) == 2 and pg.locator(".fw-notify").count() == 1, "the chat's drawer behind Order does not open the place a second time: %s" % calls
    browser.close()
    print("ok   chromium: over Order the place opens once")


def a_host_without(p):
    browser, ctx, pg, d = start(p, "chromium")
    tell(d, {"absent": True})
    asked = []
    pg.on("request", lambda r: asked.append(r.url) if "/chat/notify" in r.url else None)
    attend(pg, d)
    pg.wait_for_timeout(500)
    assert asked == [], "fig's start asks nothing about notifications: %s" % asked
    for _ in range(2):
        pg.locator(".zr-pit-knob").click()
        gear(pg)
        for _ in range(20):
            assert pg.locator(GROUP).count() == 0, "a host without the service never shows the line, not for a moment"
            pg.wait_for_timeout(50)
        pg.keyboard.press("Escape")
        pg.keyboard.press("Escape")
        pg.wait_for_selector(".zr-pit[role=dialog]", state="detached")
    assert len(asked) == 1, "it is asked once in a page's life: %s" % asked
    tell(d, {"absent": False})
    pg.reload()
    until(pg, "document.querySelector('.fw').dataset.link === 'live'")
    held = []
    pg.route("**/chat/notify/", lambda r: held.append(r))
    pg.locator(".zr-pit-knob").click()
    gear(pg)
    still(pg, 400)
    before = pg.evaluate(LINES)
    while not held:
        pg.wait_for_timeout(20)
    held[0].continue_()
    known(pg)
    still(pg, 400)
    assert pg.evaluate(LINES) == before, "an answer that comes while the settings are open moves nothing under a finger"
    pg.unroute("**/chat/notify/")
    shut(pg)
    open_settings(pg)
    assert [n[0] for n in pg.evaluate(LINES)][0] == "notify" != before[0][0], "the next opening has the line"
    pg.reload()
    until(pg, "document.querySelector('.fw').dataset.link === 'live'")
    tell(d, {"down": True})
    open_settings(pg)
    assert pg.locator(GROUP).count() == 1, "once known, the line stands from the first frame, also with the service down"
    says(pg, "No answer from the server")
    browser.close()
    print("ok   chromium: no tile on a host without the service, and no call at the start")


SIGN_OUT = "[data-action=sign-out]"


def sign_out_row(pg):
    pg.locator("[data-action=setting][data-id=device]").click()
    pg.locator(SIGN_OUT).wait_for()
    return pg.locator(SIGN_OUT)


def signing_out(p):
    browser, ctx, pg, d = start(p, "chromium")
    ctx.grant_permissions(["notifications"], origin=d.base)
    tell(d, {"signOut": True})
    attend(pg, d)
    open_view(pg)
    pg.get_by_role("button", name="Turn on").wait_for()
    row = sign_out_row(pg)
    pg.wait_for_timeout(300)
    assert "ringing" not in row.inner_text(), "a silent device is told nothing about ringing: " + row.inner_text()
    pg.locator(GROUP).click()
    pg.get_by_role("button", name="Turn on").click()
    pg.get_by_role("button", name="Ring once now").wait_for()
    row = sign_out_row(pg)
    until(pg, "document.querySelector('%s').textContent.includes('This device stops ringing too.')" % SIGN_OUT)
    picture(pg, "7-sign-out")
    row.click()
    pg.wait_for_url(re.compile("/bye"))
    assert tell(d, {})["calls"][-1] == {"method": "DELETE", "path": "devices/" + OWN, "body": {}} and tell(d, {})["state"]["devices"] == [], "taken off first"
    assert "rd=" in pg.url
    attend(pg, d)
    assert pg.evaluate("localStorage.getItem('test.push')") is None and pg.evaluate(SCOPES) == [], "and the browser holds no subscription and no worker"

    open_view(pg)
    pg.get_by_role("button", name="Turn on").click()
    pg.get_by_role("button", name="Ring once now").wait_for()
    calls = len(tell(d, {})["calls"])
    urllib.request.urlopen(d.base + "/__session?gone=1").read()
    urllib.request.urlopen(d.base + "/__drop").read()
    until(pg, "document.querySelector('.fw').dataset.link !== 'live'")
    pg.wait_for_timeout(500)
    assert len(tell(d, {})["calls"]) == calls and len(tell(d, {})["state"]["devices"]) == 1, "a session that runs out silences nothing"
    urllib.request.urlopen(d.base + "/__session?gone=0").read()

    held = []
    ctx.route(re.compile("silence-"), lambda r: held.append(r))
    pg.reload()
    until(pg, "document.querySelector('.fw').dataset.link === 'live'")
    open_settings(pg)
    row = sign_out_row(pg)
    assert "ringing" not in row.inner_text()
    row.click()
    pg.wait_for_timeout(300)
    assert held and "/bye" not in pg.url
    for one in held:
        one.continue_()
    pg.wait_for_url(re.compile("/bye"))
    assert tell(d, {})["state"]["devices"] == [], "a tap before the row knows that the device rings silences it all the same"
    ctx.unroute(re.compile("silence-"))

    attend(pg, d)
    open_view(pg)
    pg.get_by_role("button", name="Turn on").click()
    pg.get_by_role("button", name="Ring once now").wait_for()
    row = sign_out_row(pg)
    until(pg, "document.querySelector('%s').textContent.includes('stops ringing')" % SIGN_OUT)
    tell(d, {"down": True})
    pg.evaluate("() => { ServiceWorkerRegistration.prototype.unregister = async () => { throw new Error('no'); }; }")
    row.click()
    until(pg, "document.querySelector('%s')?.textContent.includes('may still ring')" % SIGN_OUT)
    pg.wait_for_url(re.compile("/bye"))

    tell(d, {"down": False})
    attend(pg, d)
    ctx.route(re.compile("/bye"), lambda r: r.abort("internetdisconnected"))
    open_settings(pg)
    row = sign_out_row(pg)
    row.click()
    told = "document.querySelector('%s')?.textContent.includes('did not open') || !document.querySelector('.fw')" % SIGN_OUT
    try:
        until(pg, told)
    except Error as e:
        assert "context was destroyed" in str(e), e
        until(pg, told)
    browser.close()
    print("ok   chromium: signing out takes the device off first, says so, and goes also when that fails")


def no_answer(p):
    browser, ctx, pg, d = start(p, "chromium")
    attend(pg, d)
    pg.locator(".zr-pit-knob").click()
    known(pg)
    tell(d, {"down": True})
    pg.locator(".fw-gear").click()
    pg.locator(GROUP).click()
    pg.get_by_role("alert").wait_for()
    assert "No answer" in pg.get_by_role("alert").inner_text()
    tell(d, {"down": False})
    pg.get_by_role("button", name="Try again", exact=True).click()
    pg.get_by_role("button", name="Turn on").wait_for()
    browser.close()
    print("ok   chromium: a server that is down says so and is asked again")


def an_iphone(p):
    browser, ctx, pg, d = start(p, "webkit", direct=None)
    attend(pg, d)
    open_view(pg)
    pg.get_by_text("Add to Home Screen").wait_for()
    assert pg.get_by_role("button", name="Turn on").count() == 0, "in a Safari tab there is no button that can not work"
    fits(pg, "Safari tab")
    picture(pg, "4-safari-tab")
    browser.close()
    print("ok   webkit: a Safari tab says how to get it on the home screen")
    for size in ({"width": 393, "height": 852}, {"width": 320, "height": 568}):
        browser, ctx, pg, d = start(p, "webkit", direct=True, size=size)
        tell(d, {"state": {"devices": [OTHER]}})
        attend(pg, d)
        open_settings(pg)
        cut = pg.evaluate("[...document.querySelectorAll('.fw-set .zr-pit-row-label')].filter((n) => n.scrollWidth > n.clientWidth).map((n) => n.textContent)")
        assert cut == [], "every group's word is whole at %d: %s" % (size["width"], cut)
        picture(pg, "5-settings-%d" % size["width"])
        pg.locator(GROUP).click()
        pg.get_by_role("button", name="Turn on").click()
        pg.get_by_role("button", name="Ring once now").wait_for()
        assert pg.evaluate("navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then((r) => r.length) : 0") == 0, "where the page itself can subscribe, no worker comes to the phone"
        fits(pg, "home screen at %d" % size["width"])
        pg.locator("[data-action=night]").click()
        pg.get_by_label("From").wait_for()
        fits(pg, "the night on the home screen at %d" % size["width"])
        picture(pg, "6-home-screen-%d" % size["width"])
        browser.close()
    print("ok   webkit: on the home screen it subscribes without a worker")


with sync_playwright() as p:
    the_worker(p)
    behind_order(p)
    a_host_without(p)
    signing_out(p)
    no_answer(p)
    an_iphone(p)
