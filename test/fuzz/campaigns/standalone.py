from engine import Campaign, Failure

FAKE_KEYBOARD = """
(() => {
  const real = window.visualViewport;
  const fake = new EventTarget();
  window.__kb = 0;
  const h = () => (real ? real.height : innerHeight) - window.__kb;
  Object.defineProperties(fake, {
    height: { get: h }, width: { get: () => (real ? real.width : innerWidth) },
    offsetTop: { get: () => 0 }, offsetLeft: { get: () => 0 }, pageTop: { get: () => 0 }, pageLeft: { get: () => 0 },
    scale: { get: () => (real ? real.scale : 1) },
  });
  if (real) for (const t of ['resize', 'scroll']) real.addEventListener(t, () => fake.dispatchEvent(new Event(t)));
  try { Object.defineProperty(window, 'visualViewport', { get: () => fake, configurable: true }); window.__fakeVV = true; } catch (e) { window.__fakeVV = false; }
  window.__setKb = (px) => { window.__kb = px; fake.dispatchEvent(new Event('resize')); };
})();
"""

LAYOUT = """async () => {
  await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)));
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const box = (s) => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
  const se = document.scrollingElement || document.documentElement;
  const pit = document.querySelector('.zr-pit');
  return { w: innerWidth, h: innerHeight, vv: window.visualViewport ? window.visualViewport.height : innerHeight, kb: window.__kb || 0,
           docW: document.documentElement.scrollWidth, docTop: se.scrollTop, winY: window.scrollY,
           status: box('.fw-status'), glyph: box('.fw-status-glyph'), input: box('.zr-input'), attach: box('.zr-attach'), pair: box('.zr-pill-pair'),
           pit: pit ? { snap: pit.dataset.snap, top: pit.getBoundingClientRect().top, docked: pit.hasAttribute('data-docked'), dragging: pit.hasAttribute('data-dragging') } : null,
           active: document.activeElement ? document.activeElement.className : '' };
}"""

SIZES = [(393, 852), (852, 393), (390, 844), (844, 390), (320, 568), (568, 320), (430, 932), (932, 430), (375, 667), (1024, 768)]
PORTRAIT = {"top": 59, "bottom": 34, "left": 0, "right": 0}
LANDSCAPE = {"top": 0, "bottom": 21, "left": 59, "right": 59}


class Standalone(Campaign):
    """figaro web as a home screen app (the page reads no display-mode, so the safe areas are what
    differ): safe areas, rotation, viewport resizes and a software keyboard that shrinks the visual viewport, on Chromium with the safe
    area override and on WebKit with the iPhone 15 profile.

    Checks after every step: the document never scrolls or overflows sideways, the composer
    stays on screen and clear of the home indicator and the keyboard, the status bar meets the
    top edge with its content below the clock, nothing sits under a landscape notch, and a full
    drawer stops under the clock."""

    name = "standalone"
    profiles = ("standalone", "iphone15")
    init_script = FAKE_KEYBOARD
    tracks_composer = False

    def start(self, run):
        run.cdp = run.ctx.new_cdp_session(run.page) if run.engine == "chromium" else None
        run.state["insets"] = {"top": 0, "bottom": 0, "left": 0, "right": 0}
        if run.cdp:
            self.insets(run)
        if not run.page.evaluate("window.__fakeVV"):
            run.state["nokb"] = True

    def expected_error(self, text):
        return 'Viewport argument key "interactive-widget"' in text

    def refit_keyboard(self, run):
        kb = run.page.evaluate("window.__kb || 0")
        fit = max(min(kb, run.page.viewport_size["height"] - 160), 0)
        if fit != kb:
            run.page.evaluate("(px) => window.__setKb(px)", fit)

    def insets(self, run):
        vp = run.page.viewport_size
        ins = dict(PORTRAIT if vp["height"] >= vp["width"] else LANDSCAPE) if vp["width"] < 1000 else {"top": 0, "bottom": 0, "left": 0, "right": 0}
        run.state["insets"] = ins if run.cdp else {"top": 0, "bottom": 0, "left": 0, "right": 0}
        if run.cdp:
            run.cdp.send("Emulation.setSafeAreaInsetsOverride", {"insets": ins})

    def gen(self, rng, i):
        r = rng.random()
        if r < 0.18:
            return {"k": "rotate"}
        if r < 0.28:
            w, h = rng.choice(SIZES)
            return {"k": "resize", "w": w, "h": h}
        if r < 0.44:
            return {"k": "keyboard", "px": rng.choice([0, 0, 260, 336, 400])}
        if r < 0.54:
            return {"k": rng.choice(["focus", "blur"])}
        if r < 0.64:
            return {"k": "send", "text": rng.choice(["hi [plain]", "a longer message that wraps onto a second line in the composer at phone width", "[long] go"])}
        if r < 0.78:
            return {"k": "pit", "key": rng.choice(["ArrowUp", "ArrowUp", "ArrowDown", "Escape"])}
        if r < 0.90:
            return {"k": "scroll", "dy": rng.choice([-2000, -300, 300, 4000])}
        return {"k": "wait", "ms": rng.choice([100, 500])}

    def apply(self, run, a):
        page = run.page
        k = a["k"]
        if k == "rotate":
            vp = page.viewport_size
            page.set_viewport_size({"width": vp["height"], "height": vp["width"]})
            self.insets(run)
            self.refit_keyboard(run)
            page.evaluate("window.dispatchEvent(new Event('orientationchange'))")
        elif k == "resize":
            page.set_viewport_size({"width": a["w"], "height": a["h"]})
            self.insets(run)
            self.refit_keyboard(run)
        elif k == "keyboard":
            if run.state.get("nokb"):
                return
            px = min(a["px"], page.viewport_size["height"] - 160)
            page.evaluate("(px) => window.__setKb(px)", max(px, 0))
        elif k == "focus":
            loc = page.locator(".zr-input:visible")
            if loc.count():
                loc.first.focus()
        elif k == "blur":
            page.evaluate("document.activeElement && document.activeElement.blur()")
        elif k == "send":
            loc = page.locator(".zr-input:visible")
            if not loc.count():
                return
            loc.first.fill(a["text"])
            try:
                page.locator(".zr-send").first.click(timeout=1500)
            except Exception:
                loc.first.fill("")
        elif k == "pit":
            knob = page.locator(".zr-pit-knob")
            if knob.count():
                knob.first.focus()
                page.keyboard.press(a["key"])
        elif k == "scroll":
            page.evaluate("(dy) => { const s = document.querySelector('[data-zr-scroll]'); if (s) s.scrollBy(0, dy); }", a["dy"])
        elif k == "wait":
            page.wait_for_timeout(a["ms"])
        else:
            raise ValueError(k)
        page.wait_for_timeout(350)

    def extra_always(self, run):
        L = run.page.evaluate(LAYOUT)
        ins = run.state["insets"]
        size = "%dx%d kb %d" % (L["w"], L["h"], L["kb"])
        if L["docW"] > L["w"] + 1:
            raise Failure("sideways", "%s: the document is %d wide" % (size, L["docW"]))
        if L["docTop"] or L["winY"]:
            raise Failure("document-scrolled", "%s: the document scrolled to %s/%s" % (size, L["docTop"], L["winY"]))
        if L["status"] and abs(L["status"]["t"]) > 1:
            raise Failure("status-gap", "%s: the status bar starts at %.1f, not the top edge" % (size, L["status"]["t"]))
        if L["glyph"] and L["glyph"]["t"] < ins["top"] - 1:
            raise Failure("under-clock", "%s: the status glyph starts at %.1f, under a %d px top inset" % (size, L["glyph"]["t"], ins["top"]))
        if L["glyph"] and L["glyph"]["l"] < ins["left"] - 1:
            raise Failure("under-notch", "%s: the status glyph starts at x %.1f, under a %d px side inset" % (size, L["glyph"]["l"], ins["left"]))
        if L["attach"] and L["attach"]["l"] < ins["left"] - 1:
            raise Failure("under-notch", "%s: attach starts at x %.1f, under a %d px side inset" % (size, L["attach"]["l"], ins["left"]))
        if L["pair"] and L["pair"]["r"] > L["w"] - ins["right"] + 1:
            raise Failure("under-notch", "%s: the send pair ends at x %.1f of %d, under a %d px side inset" % (size, L["pair"]["r"], L["w"], ins["right"]))
        pit = L["pit"]
        if L["input"] and not (pit and pit["snap"] == "full"):
            floor = L["vv"] - (0 if L["kb"] or not ins["bottom"] else 18 if L["h"] >= L["w"] else 7)
            if L["input"]["b"] > floor + 1:
                raise Failure("composer-hidden", "%s: the composer ends at %.1f, below %.1f (%s)" % (size, L["input"]["b"], floor, "the keyboard" if L["kb"] else "the home indicator's clearance"))
            if L["input"]["t"] < 0:
                raise Failure("composer-hidden", "%s: the composer starts at %.1f, above the screen" % (size, L["input"]["t"]))
        if pit and pit["snap"] == "full" and not pit["docked"] and not pit["dragging"] and pit["top"] < ins["top"] - 1:
            raise Failure("under-clock", "%s: the full drawer stops at %.1f, under a %d px top inset" % (size, pit["top"], ins["top"]))
