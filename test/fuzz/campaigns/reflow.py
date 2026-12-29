from engine import Campaign, Failure
from stack import MAIN, STORE

SIZES = [(390, 844), (844, 390), (320, 568), (568, 320), (768, 1024), (1024, 768), (1280, 800), (1920, 1080), (600, 400)]
SCROLLER = "[data-testid=transcript-scroller]"

GEOMETRY = """
(() => {
  const s = document.querySelector('%s');
  const i = document.querySelector('.zr-input');
  const r = i ? i.getBoundingClientRect() : null;
  return {
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    scroller: s ? { top: s.scrollTop, height: s.scrollHeight, client: s.clientHeight } : null,
    input: r ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height } : null,
    vw: window.innerWidth, vh: window.innerHeight,
    turns: document.querySelectorAll('.nodi-turn').length,
  };
})()
""" % SCROLLER


class Reflow(Campaign):
    name = "reflow"
    step = 40
    endpoint_flags = ("--history", 600, "--chunk", 40)
    store = STORE

    def start(self, run):
        run.state.update(bottom_before=None, last_size=None)

    def gen(self, rng, i):
        r = rng.random()
        if r < 0.30:
            w, h = rng.choice(SIZES)
            return {"k": "resize", "w": w, "h": h, "settle": rng.choice([0, 50, 400])}
        if r < 0.42:
            return {"k": "rotate", "settle": rng.choice([0, 50, 400])}
        if r < 0.55:
            return {"k": "attach", "to": "main"}
        if r < 0.65:
            return {"k": "detach"}
        if r < 0.80:
            return {"k": "wheel", "dy": rng.choice([-2400, -600, 600, 4000, 100000]), "n": rng.choice([1, 6, 20])}
        if r < 0.90:
            return {"k": "send", "n": i}
        return {"k": "wait", "ms": rng.choice([50, 300, 900])}

    def geometry(self, run):
        return run.page.evaluate(GEOMETRY)

    def near_bottom(self, g, slack=4):
        s = g["scroller"]
        return bool(s) and s["height"] - s["top"] - s["client"] <= slack

    def apply(self, run, a):
        k = a["k"]
        page = run.page
        st = run.state
        if k in ("resize", "rotate"):
            g = self.geometry(run)
            st["bottom_before"] = self.near_bottom(g)
            vp = page.viewport_size
            w, h = (a["w"], a["h"]) if k == "resize" else (vp["height"], vp["width"])
            page.set_viewport_size({"width": w, "height": h})
            page.wait_for_timeout(a["settle"])
            if a["settle"] >= 400:
                after = self.geometry(run)
                if st["bottom_before"] and after["scroller"] and not self.near_bottom(after, 64):
                    s = after["scroller"]
                    raise Failure("resize-lost-bottom", "at the bottom before a resize to %dx%d, %d px from it after %d ms" % (w, h, s["height"] - s["top"] - s["client"], a["settle"]))
        elif k == "attach":
            page.evaluate("(a) => { location.hash = a }", "#/" + STORE + "/" + MAIN)
            page.wait_for_timeout(400)
        elif k == "detach":
            page.evaluate("() => { location.hash = '#/' }")
            page.wait_for_timeout(300)
        elif k == "wheel":
            box = page.locator(SCROLLER)
            if box.count() and run.wheels:
                b = box.first.bounding_box()
                if b:
                    page.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
                    for _ in range(a["n"]):
                        page.mouse.wheel(0, a["dy"])
                        page.wait_for_timeout(16)
        elif k == "send":
            if page.locator(".zr-input").count():
                page.locator(".zr-input").fill("rf%d [plain]" % a["n"])
                try:
                    page.locator(".zr-send").click(timeout=1500)
                except Exception:
                    page.locator(".zr-input").fill("")
            page.wait_for_timeout(150)
        elif k == "wait":
            page.wait_for_timeout(a["ms"])
        else:
            raise ValueError(k)

    def extra_always(self, run):
        g = self.geometry(run)
        if g["overflowX"] > 1:
            raise Failure("overflow-x", "the document is %d px wider than the %d px viewport" % (g["overflowX"], g["vw"]))
        i = g["input"]
        if i and i["w"] > 0:
            if i["bottom"] < 0 or i["top"] > g["vh"] or i["right"] < 0 or i["left"] > g["vw"]:
                raise Failure("composer-offscreen", "the composer sits at %s in a %dx%d viewport" % ({k: round(v) for k, v in i.items()}, g["vw"], g["vh"]))
        s = g["scroller"]
        if s and not (-1 <= s["top"] <= s["height"]):
            raise Failure("scroll-range", "scrollTop %s of %s" % (s["top"], s["height"]))
