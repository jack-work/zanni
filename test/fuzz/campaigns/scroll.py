from engine import Campaign, Failure

SAMPLER = """
(() => {
  window.__sm = { on: false, rows: [], input: null };
  for (const t of ['wheel', 'keydown', 'touchstart', 'pointerdown']) {
    addEventListener(t, () => { if (window.__sm.on && window.__sm.input === null) window.__sm.input = performance.now(); }, { capture: true, passive: true });
  }
  const loop = () => {
    if (window.__sm.on) {
      const sc = document.querySelector('[data-zr-scroll]');
      if (sc) {
        const r = sc.getBoundingClientRect();
        const mid = r.top + r.height / 2;
        let id = null, top = 0, seen = 0;
        for (const t of document.querySelectorAll('.nodi-turn')) {
          const b = t.getBoundingClientRect();
          if (b.bottom > r.top && b.top < r.bottom) seen++;
          if (id === null && b.top <= mid && b.bottom >= mid) { id = t.dataset.turn; top = b.top - r.top; }
        }
        window.__sm.rows.push([performance.now(), sc.scrollTop, sc.scrollHeight, id, top, seen]);
      }
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
})();
"""

FACTS = """() => {
  const sc = document.querySelector('[data-zr-scroll]');
  if (!sc) return null;
  const i = document.querySelector('.zr-input');
  return { top: sc.scrollTop, h: sc.scrollHeight, c: sc.clientHeight, w: sc.scrollWidth, cw: sc.clientWidth,
           doc: document.documentElement.scrollWidth, vw: innerWidth,
           pill: !!document.querySelector('.zr-latest'), running: !!i && i.placeholder === 'Steer figaro',
           turns: document.querySelectorAll('.nodi-turn').length };
}"""

KEYS = ["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", "Space", "Shift+Space"]


def reversals(rows, direction, since=None, tol=3):
    found = []
    for a, b in zip(rows, rows[1:]):
        if since is not None and a[0] < since:
            continue
        if a[3] is not None and a[3] == b[3]:
            d = b[4] - a[4]
            if (d < -tol) if direction == "up" else (d > tol):
                found.append({"turn": a[3], "moved": round(d, 1), "scrollTop": [round(a[1]), round(b[1])], "scrollHeight": [a[2], b[2]]})
    return found


class Scroll(Campaign):
    """A long transcript, driven by wheel, small steps, keys, paging older, Latest and sends that stream.

    Checks after every step: scrollTop in range, nothing sideways, a viewport never blank, a
    one-way gesture never moves a turn the other way, a still reader never drifts, and the
    Latest pill agrees with where the reader is."""

    name = "scroll"
    step = 15
    door_flags = ("--history", 400, "--page", 24000, "--fps", 25, "--bytes", 3000, "--chunk", 60)
    init_script = SAMPLER
    tracks_composer = False

    def start(self, run):
        run.cdp = run.ctx.new_cdp_session(run.page) if run.engine == "chromium" else None
        run.page.wait_for_selector(".nodi-turn", timeout=15000)
        run.page.wait_for_timeout(400)

    def gen(self, rng, i):
        r = rng.random()
        if r < 0.24:
            return {"k": "wheel", "dy": rng.choice([-1400, -700, -240, -60, 60, 240, 700, 1400]), "n": rng.choice([1, 3, 8, 20]), "gap": rng.choice([10, 25, 60])}
        if r < 0.38:
            return {"k": "step", "dy": rng.choice([-60, 60]), "n": rng.choice([1, 4, 12]), "smooth": rng.random() < 0.7}
        if r < 0.50:
            return {"k": "key", "key": rng.choice(KEYS), "n": rng.choice([1, 1, 3])}
        if r < 0.58:
            return {"k": "top"}
        if r < 0.66:
            return {"k": "latest"}
        if r < 0.72:
            return {"k": "past-newest", "by": rng.choice([1, 400, 50000])}
        if r < 0.80:
            return {"k": "near-bottom", "px": rng.choice([0, 8, 20, 60, 125, 400])}
        if r < 0.90:
            return {"k": "send", "text": rng.choice(["scroll check one", "a second prompt", "harbours, twenty lines"])}
        if r < 0.95:
            return {"k": "fling", "dy": rng.choice([-3000, -900, 900, 3000]), "speed": rng.choice([800, 2500])}
        return {"k": "wait", "ms": rng.choice([100, 600, 1500])}

    def facts(self, run):
        return run.page.evaluate(FACTS)

    def sample(self, run, on):
        if on:
            run.page.evaluate("window.__sm.rows.length = 0; window.__sm.input = null; window.__sm.on = true")
            return None
        run.page.evaluate("window.__sm.on = false")
        return run.page.evaluate("window.__sm.rows")

    def centre(self, run):
        return run.page.evaluate("(() => { const r = document.querySelector('[data-zr-scroll]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()")

    def apply(self, run, a):
        page = run.page
        k = a["k"]
        direction = None
        self.sample(run, True)
        if k == "wheel":
            if not run.wheels:
                return
            x, y = self.centre(run)
            page.mouse.move(x, y)
            for _ in range(a["n"]):
                page.mouse.wheel(0, a["dy"])
                page.wait_for_timeout(a["gap"])
            direction = "up" if a["dy"] < 0 else "down"
        elif k == "step":
            for _ in range(a["n"]):
                if a["dy"] < 0:
                    page.evaluate("document.querySelector('[data-zr-scroll]').dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }))")
                page.evaluate("(a) => document.querySelector('[data-zr-scroll]').scrollBy({ top: a[0], behavior: a[1] ? 'smooth' : 'instant' })", [a["dy"], a["smooth"]])
                page.wait_for_timeout(110)
            direction = "up" if a["dy"] < 0 else "down"
        elif k == "key":
            page.evaluate("document.querySelector('[data-zr-scroll]').focus({ preventScroll: true })")
            for _ in range(a["n"]):
                page.keyboard.press(a["key"])
                page.wait_for_timeout(80)
            direction = "up" if a["key"] in ("PageUp", "Home", "ArrowUp", "Shift+Space") else "down"
        elif k == "top":
            page.evaluate("document.querySelector('[data-zr-scroll]').scrollTop = 0")
            page.wait_for_timeout(900)
        elif k == "latest":
            pill = page.locator(".zr-latest")
            if pill.count():
                running = self.facts(run)["running"]
                pill.first.click()
                page.wait_for_timeout(1600)
                f = self.facts(run)
                left = f["h"] - f["c"] - f["top"]
                if left > (40 if running or f["running"] else 3):
                    raise Failure("latest-short", "Latest left the reader %.0f px above the bottom" % left)
        elif k == "past-newest":
            page.evaluate("(by) => { const s = document.querySelector('[data-zr-scroll]'); s.scrollTop = s.scrollHeight + by; }", a["by"])
            page.wait_for_timeout(500)
            f = self.facts(run)
            if f["top"] > f["h"] - f["c"] + 1:
                raise Failure("scroll-range", "seeking %d px past the newest left scrollTop %.0f of %d" % (a["by"], f["top"], f["h"] - f["c"]))
        elif k == "near-bottom":
            page.evaluate("(px) => { const s = document.querySelector('[data-zr-scroll]'); s.scrollTop = s.scrollHeight - s.clientHeight - px; }", a["px"])
            page.wait_for_timeout(400)
        elif k == "send":
            f = self.facts(run)
            if f["running"]:
                return
            page.locator(".zr-input").fill(a["text"])
            if run.touch:
                page.locator(".zr-send").click(timeout=3000)
            else:
                page.locator(".zr-input").press("Enter")
            page.wait_for_timeout(700)
            f = self.facts(run)
            left = f["h"] - f["c"] - f["top"]
            if f["running"] and left > 40 and not f["pill"]:
                raise Failure("send-not-followed", "a send left the reader %.0f px above a streaming reply and no Latest pill" % left)
        elif k == "fling":
            if run.cdp is None:
                return
            x, y = self.centre(run)
            run.cdp.send("Input.synthesizeScrollGesture", {"x": x, "y": y, "yDistance": -a["dy"], "speed": a["speed"], "gestureSourceType": "touch" if run.touch else "mouse"})
            direction = "up" if a["dy"] < 0 else "down"
        elif k == "wait":
            page.wait_for_timeout(a["ms"])
        else:
            raise ValueError(k)
        page.wait_for_timeout(250)
        rows = self.sample(run, False)
        if direction:
            j = reversals(rows, direction, page.evaluate("window.__sm.input"))
            if j:
                raise Failure("scroll-reversal", "%d frame(s) moved a turn against a %s %s: %s" % (len(j), direction, k, j[:2]))
        blank = [r for r in rows if r[5] == 0 and r[2] > 0]
        if blank:
            raise Failure("blank-viewport", "%d frame(s) with no turn in view during %s" % (len(blank), k))

    def extra_always(self, run):
        f = self.facts(run)
        if f is None:
            raise Failure("no-scroller", "the transcript has no scroller")
        if not (-1 <= f["top"] <= f["h"] - f["c"] + 1):
            raise Failure("scroll-range", "scrollTop %.0f of %d" % (f["top"], f["h"] - f["c"]))
        if f["doc"] > f["vw"] + 1 or f["w"] > f["cw"] + 1:
            raise Failure("sideways", "document %d of %d, scroller %d of %d" % (f["doc"], f["vw"], f["w"], f["cw"]))
        if f["running"]:
            return
        self.sample(run, True)
        run.page.wait_for_timeout(600)
        rows = self.sample(run, False)
        moved = [(a[3], round(b[4] - a[4], 1)) for a, b in zip(rows, rows[1:]) if a[3] is not None and a[3] == b[3] and abs(b[4] - a[4]) > 1.5]
        if moved and not self.facts(run)["running"]:
            raise Failure("scroll-drift", "%d frame(s) moved with no input: %s" % (len(moved), moved[:3]))
        f = self.facts(run)
        left = f["h"] - f["c"] - f["top"]
        if f["pill"] and left <= 2:
            raise Failure("pill-at-bottom", "the Latest pill shows with the reader %.0f px from the bottom" % left)
        if not f["pill"] and left > 2 * f["c"]:
            raise Failure("no-pill-far-up", "no Latest pill with the reader %.0f px above the bottom" % left)
