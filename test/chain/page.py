import os
import re
import time

from playwright.sync_api import expect, sync_playwright

from way import chain, code, fill

SETUPS = {
    "phone": ("webkit", {"viewport": {"width": 393, "height": 852}, "device_scale_factor": 2, "is_mobile": True, "has_touch": True}),
    "wide": ("chromium", {"viewport": {"width": 1200, "height": 850}}),
}
P256 = "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"
WAIT = int(os.environ.get("FIG_ROWS_WAIT", "20000"))


class Hand:
    def __init__(self, page, touch, out, names):
        self.page, self.touch, self.out, self.names = page, touch, out, names
        self.trouble, self.wait = [], WAIT
        page.on("pageerror", lambda e: self.trouble.append(str(e)))
        page.on("console", lambda m: self.trouble.append(m.text) if "Content Security Policy" in m.text else None)

    def wire(self):
        self.is_cut, self.open, self.holding, self.held = False, [], "", []

        def took(ws):
            if self.is_cut:
                return ws.close(code=1012)
            far = ws.connect_to_server()
            self.open.append(ws)
            far.on_message(lambda m: self.held.append((ws, m)) if self.holding and self.holding in m and "form.delta" in m else ws.send(m))

        self.page.route_web_socket(re.compile("/chat/rpc"), took)

    def cut(self, _):
        self.is_cut = True
        for ws in self.open:
            ws.close(code=1012)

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
        self.page.goto(path if path.startswith("https:") else chain["fig"] + path, timeout=self.wait)

    def reload(self, _):
        self.page.reload(timeout=self.wait)

    def type(self, sel, text):
        self.find(sel).fill(text, timeout=self.wait)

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
        if self.page.locator(".fw-beside").count() == 0:
            self.tap(".zr-pit-knob")
        self.see(".fw-new-chat")

    def keep(self, name, pattern):
        self.at(pattern)
        self.names[name] = re.search(pattern, self.page.url)[1]

    def chat(self, text):
        self.go("/chat/")
        self.see(".fw[data-link=live]")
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


def walk(rows, names, say, out, only=None):
    with sync_playwright() as p:
        for setup, (kind, look) in SETUPS.items():
            if only and only != setup:
                continue
            browser = getattr(p, kind).launch(proxy={"server": chain["proxy"]}, args=["--no-sandbox"] if kind == "chromium" else [])
            states = {}
            for row in rows:
                if setup not in row.get("at", list(SETUPS)):
                    continue
                if row.get("as") and row["as"] not in states:
                    say(setup, row["name"], False, "nobody could sign in", 0)
                    continue
                here = {**names, "word": f"word-{setup}-{len(say.told)}"}
                context = browser.new_context(ignore_https_errors=True, storage_state=states.get(row.get("as")), **look)
                hand = Hand(context.new_page(), look.get("has_touch", False), out, here)
                if row.get("red"):
                    hand.wait = min(WAIT, 9000)
                if any("cut" in s or "hold" in s for s in row["steps"]):
                    hand.wire()
                begun, at, why = time.time(), None, ""
                try:
                    for at in row["steps"]:
                        hand.step(at)
                    if row.get("state"):
                        states[row["state"]] = context.storage_state()
                    if hand.trouble:
                        why = f"the page complained: {hand.trouble[:3]}"
                except Exception as e:
                    seen = " | ".join(t for t in hand.page.locator("body").inner_text().splitlines() if t.strip())[:500]
                    why = f"at {at}: {str(e)[:500]}\n      on {hand.page.url}\n      it reads: {seen}\n      {hand.trouble[:3]}"
                if why or row.get("shot"):
                    hand.page.screenshot(path=f"{out}/{setup}-{re.sub('[^a-z0-9]+', '-', row['name'].lower())[:60]}.png")
                say(setup, row["name"], not why, why, time.time() - begun, row.get("red"), str(at))
                context.close()
            browser.close()
