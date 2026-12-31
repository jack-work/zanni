import os
import re
import time

from playwright.sync_api import expect, sync_playwright

from way import FILES, chain, code, fill

SETUPS = {
    "phone": ("webkit", {"viewport": {"width": 393, "height": 852}, "device_scale_factor": 2, "is_mobile": True, "has_touch": True, "locale": "en"}),
    "wide": ("chromium", {"viewport": {"width": 1200, "height": 850}, "locale": "en-US"}),
}
P256 = "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"
HERE = os.path.dirname(os.path.abspath(__file__))
WAIT = int(os.environ.get("FIG_ROWS_WAIT", "20000"))


def shut(ws):
    return ws._loop.create_task(ws._impl_obj.close(code=1012))


class Hand:
    def __init__(self, page, touch, out, names):
        self.page, self.touch, self.out, self.names = page, touch, out, names
        self.trouble, self.wait, self.query = [], WAIT, ""
        self.wire_tape, begun = [], time.time()

        def tape(way, path, said):
            self.wire_tape.append(f"{time.time() - begun:8.3f} {way} {path} {said if isinstance(said, str) else f'{len(said)} bytes'}")

        def line(ws):
            path = ws.url.split("/chat/")[-1].split("?")[0]
            ws.on("framesent", lambda said: tape(">", path, said))
            ws.on("framereceived", lambda said: tape("<", path, said))
            ws.on("close", lambda _: tape("x", path, "closed"))

        self.done = []
        page.on("response", lambda r: r.request.method == "POST" and self.done.append(f"{r.status} {r.url}"))
        page.on("websocket", line)
        page.on("pageerror", lambda e: self.trouble.append(str(e)))
        page.on("console", lambda m: self.trouble.append(m.text) if "Content Security Policy" in m.text else None)

    def wire(self):
        self.is_cut, self.open, self.holding, self.held, self.snipping = False, [], "", [], ""

        def took(ws):
            if self.is_cut:
                return shut(ws)
            far = ws.connect_to_server()
            self.open.append(ws)
            lost = []

            def back(m):
                if lost == ["after"] and '"result"' in m and '"cursor"' in m:
                    self.cut(True)
                elif self.holding and self.holding in m and "form.delta" in m:
                    self.held.append((ws, m))
                elif not lost:
                    ws.send(m)

            def forth(m):
                at = self.snipping if '"figaro.qua"' in m else ""
                if not at:
                    return far.send(m)
                self.snipping = ""
                if at != "before":
                    lost.append(at)
                    far.send(m)
                if at != "after":
                    self.cut(True)

            far.on_message(back)
            ws.on_message(forth)

        self.page.route_web_socket(re.compile("/chat/rpc"), took)

    def cut(self, _):
        self.is_cut = True
        for ws in self.open:
            shut(ws)

    def snip(self, at):
        self.snipping = at

    def mend(self, _):
        self.is_cut = False

    def hold(self, form):
        self.holding = form

    def release(self, text):
        end = time.time() + self.wait / 1000
        while not any(text in m for _, m in self.held):
            assert time.time() < end, f"figaro never told {text}"
            self.page.wait_for_timeout(50)
        self.holding = ""
        for ws, m in self.held:
            ws.send(m)

    def enrol(self, name):
        device = {"name": name, "subscription": {"endpoint": "https://fcm.googleapis.com/fcm/send/" + name, "keys": {"p256dh": P256, "auth": "AAAAAAAAAAAAAAAAAAAAAA"}}}
        got = self.page.request.post(chain["fig"] + "/chat/notify/devices", data=device, headers={"Origin": chain["fig"]})
        assert got.ok, (got.status, got.text())

    def find(self, sel):
        return self.page.locator(sel).locator("visible=true").first

    def tap(self, sel):
        at = self.find(sel)
        at.tap(timeout=self.wait) if self.touch else at.click(timeout=self.wait)

    def go(self, path):
        url, mark, place = (path if path.startswith("https:") else chain["fig"] + path).partition("#")
        self.page.goto(url + self.query + mark + place, timeout=self.wait)

    def file(self, sel, *names):
        kinds = {".png": ("image/png", "@png"), ".pdf": ("application/pdf", "@pdf"), ".txt": ("text/plain", "@text"), ".webm": ("audio/webm", "@webm")}
        given = [(n, *kinds[os.path.splitext(n)[1]]) for n in names]
        self.page.locator(sel).set_input_files([{"name": n, "mimeType": kind, "buffer": FILES[body]} for n, kind, body in given])

    def drawn(self, sel):
        self.see(sel)
        until = "e => e.complete && e.naturalWidth > 0"
        end = time.time() + self.wait / 1000
        while not self.find(sel).evaluate(until):
            assert time.time() < end, f"{sel} is not drawn"
            self.page.wait_for_timeout(50)

    def reload(self, _):
        self.page.reload(timeout=self.wait)

    def type(self, sel, text):
        self.find(sel).fill(text, timeout=self.wait)

    def choose(self, sel, value):
        expect(self.find(sel)).to_be_enabled(timeout=self.wait)
        self.find(sel).select_option(value, timeout=self.wait)

    def press(self, key):
        self.page.keyboard.press(key)

    def see(self, *sels):
        for sel in sels:
            expect(self.find(sel)).to_be_visible(timeout=self.wait)

    def gone(self, *sels):
        for sel in sels:
            expect(self.page.locator(sel).locator("visible=true")).to_have_count(0, timeout=self.wait)

    def says(self, sel, text):
        expect(self.find(sel)).to_contain_text(re.compile(text, re.S), timeout=self.wait)

    def count(self, sel, n):
        expect(self.page.locator(sel).locator("visible=true")).to_have_count(n, timeout=self.wait)

    def at(self, url):
        expect(self.page).to_have_url(re.compile(url), timeout=self.wait)

    def list(self, _):
        if self.page.locator(".fw-beside").count() == 0 and not self.page.locator(".fw-new-chat").locator("visible=true").count():
            back = self.page.locator(".fw-pit-back").locator("visible=true")
            self.tap(".fw-pit-back" if back.count() else ".zr-pit-knob")
        self.see(".fw-new-chat")

    def unfold(self, sel):
        if self.page.locator(sel).locator("visible=true").count():
            self.tap(sel)

    def landed(self, _):
        self.go("/chat/")
        self.at("#/[^/]+/[0-9a-f]{32}$")
        self.see(".fw[data-link=live]", ".zr-input")

    def keep(self, name, pattern):
        self.at(pattern)
        self.names[name] = re.search(pattern, self.page.url)[1]

    def chat(self, text):
        self.landed(True)
        self.list("open")
        self.tap(".fw-new-chat")
        self.type(".fw-new-sheet textarea", text)
        self.tap(".fw-new-sheet button[type=submit]")
        self.gone(".fw-new-sheet")

    def send(self, text):
        self.type(".zr-input", text)
        self.tap(".zr-send")

    def menu(self, row):
        self.tap(".fw-status-name")
        self.tap(f".fw-menu [data-action={row}]")

    def setting(self, group):
        self.list("open")
        self.tap("[data-action=settings]")
        self.tap(f"[data-action=setting][data-id={group}]")

    def flip(self, sel):
        was = self.find(sel).get_attribute("aria-pressed", timeout=self.wait)
        self.names["flipped"] = "false" if was == "true" else "true"
        self.tap(sel)
        self.flipped(sel)

    def flipped(self, sel):
        expect(self.find(sel)).to_have_attribute("aria-pressed", self.names["flipped"], timeout=self.wait)

    def has(self, sel, name, value):
        expect(self.find(sel)).to_have_attribute(name, re.compile(value), timeout=self.wait)

    def holds(self, sel, value):
        expect(self.find(sel)).to_have_value(re.compile(value), timeout=self.wait)

    def box(self, sel):
        self.see(sel)
        at = self.find(sel).bounding_box()
        return at["x"], at["y"], at["width"], at["height"]

    def still(self, sel):
        was, now, end = None, self.box(sel), time.time() + self.wait / 1000
        while was is None or max(abs(a - b) for a, b in zip(was, now)) > 0.5:
            assert time.time() < end, f"{sel} never comes to rest: {was}, {now}"
            self.page.wait_for_timeout(250)
            was, now = now, self.box(sel)
        return now

    def drag(self, sel, to):
        x, y, w, h = self.still(sel)
        x, y = x + min(w / 2, 40), y + h / 2
        X, Y = (x + to[0], y + to[1]) if isinstance(to, list) else (lambda b: (b[0] + b[2] / 2, b[1] + b[3] / 2))(self.still(to))
        ways = [(x + (X - x) * i / 12, y + (Y - y) * i / 12) for i in range(1, 13)]
        if self.touch:
            finger = lambda *a: self.page.evaluate("a => window.finger(...a)", list(a))
            finger("down", x, y)
            self.page.wait_for_timeout(450)
            for a, b in ways:
                finger("move", a, b)
                self.page.wait_for_timeout(16)
            self.page.wait_for_timeout(250)
            return finger("up", X, Y)
        self.page.mouse.move(x, y)
        self.page.mouse.down()
        for a, b in ways:
            self.page.mouse.move(a, b)
            self.page.wait_for_timeout(16)
        self.page.wait_for_timeout(250)
        self.page.mouse.up()

    def kept(self, path):
        end = time.time() + self.wait / 1000
        while not any(r.endswith(path) and r.startswith("200") for r in self.done):
            assert time.time() < end, f"nothing was sent to {path}: {self.done[-5:]}"
            self.page.wait_for_timeout(50)

    def apart(self, one, other):
        (a, b, w, _), (c, d, *_) = self.still(one), self.still(other)
        return round(100 * (c - a) / w), round(100 * (d - b) / w)

    def mark(self, one, other):
        self.marked = self.apart(one, other)

    def shifted(self, one, other):
        now = self.apart(one, other)
        assert max(abs(now[0] - self.marked[0]), abs(now[1] - self.marked[1])) > 15, f"{other} stands where it stood: {self.marked}, {now}"
        self.marked = now

    def stands(self, one, other):
        now = self.apart(one, other)
        assert max(abs(now[0] - self.marked[0]), abs(now[1] - self.marked[1])) < 4, f"{other} does not stand where it was put: {self.marked}, {now}"

    def signin(self, person):
        who = chain["people"][person]
        self.at("^" + re.escape(chain["login"]))
        self.type("#username-textfield", who["name"])
        self.type("#password-textfield", who["password"])
        self.tap("#sign-in-button")
        self.see("#otp-input input")
        self.page.locator("#otp-input input").first.click()
        self.page.keyboard.type(code(who["totp"]))

    def step(self, step):
        (verb, given), = fill(step, self.names).items()
        getattr(self, verb)(*(given if isinstance(given, list) else [given]))


def steps(hand, row):
    if any("cut" in s or "hold" in s or "snip" in s for s in row["steps"]):
        hand.wire()
    at = None
    try:
        for at in row["steps"]:
            hand.step(at)
        return at, f"the page complained: {hand.trouble[:3]}" if hand.trouble else ""
    except Exception as e:
        return at, f"at {at}: {str(e)[:500]}"


def evidence(hand, kept, why):
    trouble = hand.trouble[:3]
    try:
        hand.page.screenshot(path=kept + ".png")
        seen = " | ".join(t for t in hand.page.locator("body").inner_text(timeout=5000).splitlines() if t.strip())[:500]
    except Exception as e:
        seen = f"nothing, {str(e)[:200]}"
    if not why:
        return why
    with open(kept + ".wire", "w") as f:
        f.write("\n".join(hand.wire_tape))
    return f"{why}\n      on {hand.page.url}\n      it reads: {seen}\n      {trouble}"


def walk(rows, names, say, out, only=None):
    with sync_playwright() as p:
        for setup, (kind, look) in SETUPS.items():
            if only and only != setup:
                continue
            start = lambda: getattr(p, kind).launch(proxy={"server": chain["proxy"]}, args=["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] if kind == "chromium" else [])
            browser, states = start(), {}
            for row in rows:
                if setup not in row.get("at", list(SETUPS)):
                    continue
                if row.get("as") and row["as"] not in states:
                    say(setup, row["name"], False, "nobody could sign in", 0)
                    continue
                here = {**names, **chain.get("orders", {}).get(setup, {}), "setup": setup, "word": f"word-{setup}-{len(say.told)}"}
                context = browser.new_context(ignore_https_errors=True, storage_state=states.get(row.get("as")), **look)
                hand, crashed = Hand(context.new_page(), look.get("has_touch", False), out, here), []
                hand.page.on("crash", lambda _: crashed.append(True))
                if kind == "webkit":
                    context.add_init_script(open(HERE + "/finger.js").read())
                if row.get("sound") and kind == "webkit":
                    context.add_init_script(open(HERE + "/../handsfree-capture-rig.js").read())
                    context.add_init_script(open(HERE + "/silent.js").read())
                    hand.query = '?rig={"audio":"fake"}'
                begun = time.time()
                at, why = steps(hand, row)
                if row.get("state") and not why:
                    states[row["state"]] = context.storage_state()
                if why or row.get("shot"):
                    why = evidence(hand, f"{out}/{setup}-{re.sub('[^a-z0-9]+', '-', row['name'].lower())[:60]}", why)
                say(setup, row["name"], not why, ("the browser's page crashed, " if crashed else "") + why, time.time() - begun, row.get("red"), str(at))
                if crashed:
                    browser.close()
                    browser = start()
                else:
                    context.close()
            browser.close()
