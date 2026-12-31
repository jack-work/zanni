import os
import re
import time

from playwright.sync_api import expect, sync_playwright

from way import chain, code, fill

SETUPS = {
    "phone": ("webkit", {"viewport": {"width": 393, "height": 852}, "device_scale_factor": 2, "is_mobile": True, "has_touch": True}),
    "wide": ("chromium", {"viewport": {"width": 1200, "height": 850}}),
}
WAIT = int(os.environ.get("FIG_ROWS_WAIT", "20000"))


class Hand:
    def __init__(self, page, touch, out, names):
        self.page, self.touch, self.out, self.names = page, touch, out, names
        self.trouble = []
        page.on("pageerror", lambda e: self.trouble.append(str(e)))
        page.on("console", lambda m: self.trouble.append(m.text) if "Content Security Policy" in m.text else None)

    def find(self, sel):
        return self.page.locator(sel).locator("visible=true").first

    def tap(self, sel):
        at = self.find(sel)
        at.tap(timeout=WAIT) if self.touch else at.click(timeout=WAIT)

    def go(self, path):
        self.page.goto(path if path.startswith("https:") else chain["fig"] + path, timeout=WAIT)

    def reload(self, _):
        self.page.reload(timeout=WAIT)

    def type(self, sel, text):
        self.find(sel).fill(text, timeout=WAIT)

    def press(self, key):
        self.page.keyboard.press(key)

    def see(self, *sels):
        for sel in sels:
            expect(self.find(sel)).to_be_visible(timeout=WAIT)

    def gone(self, *sels):
        for sel in sels:
            expect(self.page.locator(sel).locator("visible=true")).to_have_count(0, timeout=WAIT)

    def says(self, sel, text):
        expect(self.find(sel)).to_contain_text(re.compile(text, re.S), timeout=WAIT)

    def count(self, sel, n):
        expect(self.page.locator(sel).locator("visible=true")).to_have_count(n, timeout=WAIT)

    def at(self, url):
        expect(self.page).to_have_url(re.compile(url), timeout=WAIT)

    def list(self, _):
        if self.page.locator(".fw-beside").count() == 0:
            self.tap(".zr-pit-knob")
        self.see(".fw-new-chat")

    def keep(self, name, pattern):
        self.at(pattern)
        self.names[name] = re.search(pattern, self.page.url)[1]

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
                say(setup, row["name"], not why, why, time.time() - begun)
                context.close()
            browser.close()
