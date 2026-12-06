from campaigns.gestures import Gestures
from engine import Failure

CLICKS = """
(() => {
  window.__clicks = [];
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    const inPit = !!t.closest('.zr-pit, .zr-pit-scrim');
    window.__clicks.push({ inPit, what: (t.className && typeof t.className === 'string' ? t.className : t.tagName).slice(0, 60), at: performance.now() });
  }, true);
})();
"""

REST = """async () => {
  const pit = document.querySelector('.zr-pit');
  if (!pit) return null;
  await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)));
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const probe = document.createElement('div');
  probe.style.position = 'fixed';
  probe.style.paddingTop = 'env(safe-area-inset-top, 0px)';
  document.body.appendChild(probe);
  const safe = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  const t = getComputedStyle(pit).transform;
  const y = !t || t === 'none' ? 0 : new DOMMatrixReadOnly(t).m42;
  const vv = window.visualViewport ? window.visualViewport.height : innerHeight;
  const scrim = document.querySelector('.zr-pit-scrim');
  return { snap: pit.dataset.snap, docked: pit.hasAttribute('data-docked'), dragging: pit.hasAttribute('data-dragging'), y, h: pit.offsetHeight, vv, safe,
           scrimOpen: !!(scrim && scrim.hasAttribute('data-open')), scrimOpacity: scrim ? parseFloat(getComputedStyle(scrim).opacity) : null };
}"""

STARTS = ["knob", "head", "body-top", "body-mid"]


class Drawer(Gestures):
    """The pit: open, drag from every handle at every speed, release or cancel, tap through.

    Checks after every step: a settled drawer rests exactly on its detent, the scrim agrees
    with it, and a drag or a scrim tap never lands a click on the page under the drawer."""

    name = "drawer"
    profiles = ("phone", "standalone", "desktop")
    init_script = CLICKS

    def gen(self, rng, i):
        r = rng.random()
        if r < 0.15:
            return {"k": "pit", "how": rng.choice(["grip-tap", "grip-key", "handle-up", "handle-down", "snap-full", "escape"])}
        if r < 0.55:
            return {"k": "drag", "from": rng.choice(STARTS), "dy": rng.choice([-700, -420, -260, -120, -40, -12, 12, 40, 120, 260, 420, 700]),
                    "dx": rng.choice([0, 0, 0, 30, -60]), "ms": rng.choice([40, 120, 300, 700]), "steps": rng.choice([2, 6, 16]),
                    "hold": rng.choice([0, 0, 150]), "release": rng.choice(["up", "up", "up", "cancel"])}
        if r < 0.65:
            return {"k": "scrim", "x": round(rng.random(), 3), "y": round(rng.random() * 0.3, 3)}
        if r < 0.73:
            return {"k": "body-scroll-drag", "dy": rng.choice([-200, 200, 400]), "gap": rng.choice([0, 60, 200])}
        if r < 0.80:
            return {"k": "row", "n": rng.randrange(8)}
        if r < 0.86:
            return {"k": "double", "gap": rng.choice([0, 30, 120])}
        if r < 0.92:
            return {"k": "send", "text": rng.choice(["hi [plain]", "[long] go"])}
        return {"k": "wait", "ms": rng.choice([60, 300, 900])}

    def point(self, run, where):
        page = run.page
        sel = {"knob": ".zr-pit-knob", "head": ".zr-pit-head", "body-top": ".zr-pit-body", "body-mid": ".zr-pit-body"}[where]
        loc = page.locator(sel)
        if not loc.count():
            return None
        b = loc.first.bounding_box()
        if not b or b["height"] <= 0:
            return None
        vp = page.viewport_size
        frac = {"knob": 0.5, "head": 0.25, "body-top": 0.06, "body-mid": 0.5}[where]
        x = b["x"] + b["width"] * (0.3 if where == "head" else 0.5)
        y = b["y"] + b["height"] * frac
        if not (1 <= y <= vp["height"] - 1):
            return None
        return min(max(x, 1), vp["width"] - 1), y

    def drag(self, run, x, y, dx, dy, ms, steps, release, hold=0):
        page = run.page
        vp = page.viewport_size
        x2 = min(max(x + dx, 1), vp["width"] - 1)
        y2 = min(max(y + dy, 1), vp["height"] - 1)
        gap = max(ms // steps, 1)
        if run.touch:
            self.touch(run, "touchStart", [(x, y)])
            for i in range(1, steps + 1):
                self.touch(run, "touchMove", [(x + (x2 - x) * i / steps, y + (y2 - y) * i / steps)])
                page.wait_for_timeout(gap)
            if hold:
                page.wait_for_timeout(hold)
            self.touch(run, "touchEnd" if release == "up" else "touchCancel", [])
        else:
            page.mouse.move(x, y)
            page.mouse.down()
            for i in range(1, steps + 1):
                page.mouse.move(x + (x2 - x) * i / steps, y + (y2 - y) * i / steps)
                page.wait_for_timeout(gap)
            if hold:
                page.wait_for_timeout(hold)
            page.mouse.up()

    def apply(self, run, a):
        page = run.page
        k = a["k"]
        page.evaluate("window.__clicks.length = 0")
        before = self.rest(run)
        if k == "drag":
            p = self.point(run, a["from"])
            if p:
                self.drag(run, p[0], p[1], a["dx"], a["dy"], a["ms"], a["steps"], a["release"], a["hold"])
                page.wait_for_timeout(80)
                if abs(a["dy"]) >= 40 and before and not before["docked"]:
                    leaked = [c for c in page.evaluate("window.__clicks") if not c["inPit"]]
                    if leaked:
                        raise Failure("tap-through", "a drag on the drawer clicked the page under it: %s" % leaked[:2])
        elif k == "scrim":
            loc = page.locator(".zr-pit-scrim[data-open]")
            if loc.count():
                vp = page.viewport_size
                x, y = a["x"] * vp["width"], max(a["y"] * vp["height"], 2)
                top = page.evaluate("document.querySelector('.zr-pit').getBoundingClientRect().top")
                if y < top - 2:
                    if run.touch:
                        page.touchscreen.tap(x, y)
                    else:
                        page.mouse.click(x, y)
                    page.wait_for_timeout(80)
                    leaked = [c for c in page.evaluate("window.__clicks") if not c["inPit"]]
                    if leaked:
                        raise Failure("tap-through", "a tap on the scrim clicked the page under it: %s" % leaked[:2])
        elif k == "body-scroll-drag":
            body = page.locator(".zr-pit-body")
            if body.count() and before and before["snap"] != "closed":
                page.evaluate("(dy) => { const b = document.querySelector('.zr-pit-body'); b.scrollTop = Math.max(0, b.scrollTop + dy); }", a["dy"])
                page.wait_for_timeout(a["gap"])
                p = self.point(run, "body-top")
                if p:
                    self.drag(run, p[0], p[1], 0, 260, 200, 8, "up")
        elif k == "row":
            rows = page.locator(".zr-pit[data-open] .zr-pit-body button:visible")
            n = rows.count()
            if n:
                try:
                    rows.nth(a["n"] % n).click(timeout=1000)
                except Exception:
                    pass
        elif k == "double":
            p = self.point(run, "knob")
            if p:
                for _ in range(2):
                    if run.touch:
                        page.touchscreen.tap(*p)
                    else:
                        page.mouse.click(*p)
                    page.wait_for_timeout(a["gap"])
        else:
            Gestures.apply(self, run, a)
            return
        page.wait_for_timeout(40)

    def rest(self, run):
        return run.page.evaluate(REST)

    def extra_always(self, run):
        Gestures.extra_always(self, run)
        r = self.rest(run)
        if not r or r["dragging"]:
            return
        if r["docked"]:
            return
        want = {"closed": 0, "half": r["h"] - r["vv"] / 2, "full": r["h"] - r["vv"] + r["safe"]}.get(r["snap"])
        if want is None:
            raise Failure("pit-detent", "snap %r" % r["snap"])
        if abs(r["y"] - want) > 2:
            raise Failure("pit-detent", "a settled %s drawer sits at %.1f, its detent is %.1f" % (r["snap"], r["y"], want))
        if r["scrimOpen"] != (r["snap"] != "closed"):
            raise Failure("pit-scrim", "the scrim reads open=%s with the drawer %s" % (r["scrimOpen"], r["snap"]))
        if r["snap"] == "closed" and r["scrimOpacity"] not in (None, 0):
            raise Failure("pit-scrim", "a closed drawer leaves the scrim at opacity %s" % r["scrimOpacity"])
