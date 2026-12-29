import json
import os
import random
import re
import sys
import time
import traceback

from playwright.sync_api import sync_playwright

from stack import MAIN, Stack

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from figchat_kit import reusing  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
REGRESS = os.path.join(HERE, "regress")

PROFILES = {
    "phone": dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True),
    "desktop": dict(viewport={"width": 1280, "height": 800}),
    "standalone": dict(viewport={"width": 393, "height": 852}, screen={"width": 393, "height": 852}, device_scale_factor=3, is_mobile=True, has_touch=True),
    "iphone15": dict(device="iPhone 15", engine="webkit", viewport={"width": 393, "height": 852}, screen={"width": 393, "height": 852}),
}


class Browsers:
    """One browser per engine, launched when a profile first asks for it."""

    def __init__(self, playwright, args=()):
        self.playwright = playwright
        self.args = list(args)
        self.open = {}

    def __call__(self, engine="chromium"):
        if engine not in self.open:
            kind = getattr(self.playwright, engine)
            self.open[engine] = kind.launch(args=self.args) if engine == "chromium" else reusing(kind.launch())
        return self.open[engine]

    def context_options(self, profile, engine=None):
        opts = dict(PROFILES[profile])
        own = opts.pop("engine", "chromium")
        engine = engine or own
        device = opts.pop("device", None)
        if device:
            base = dict(self.playwright.devices[device])
            base.pop("default_browser_type", None)
            base.update(opts)
            opts = base
        return engine, opts

    def close(self):
        for b in self.open.values():
            b.close()
        self.open.clear()

INIT = """
(() => {
  window.__fz = { errors: [], rejections: [] };
  window.addEventListener('error', (e) => window.__fz.errors.push('error: ' + e.message));
  window.addEventListener('unhandledrejection', (e) => window.__fz.rejections.push(String(e.reason && e.reason.stack || e.reason)));
})();
"""


IGNORED_VIEWPORT_KEY = 'Viewport argument key "interactive-widget" not recognized'


class Failure(Exception):
    def __init__(self, invariant, message, step=None):
        super().__init__("%s: %s" % (invariant, message))
        self.invariant = invariant
        self.message = message
        self.step = step


class Run:
    """One page against one stack. Campaigns drive it; the engine checks it after every step."""

    def __init__(self, browser, bundle, campaign, profile, gateway=None, engine=None):
        self.campaign = campaign
        self.profile = profile
        self.stack = Stack(bundle, step=campaign.step, gateway=gateway if campaign.needs_gateway else None, speech=campaign.needs_speech, endpoint_flags=campaign.endpoint_flags, store=campaign.store)
        self.engine, opts = browser.context_options(profile, engine)
        if opts.get("is_mobile"):
            opts["reduced_motion"] = "no-preference"
        self.touch = bool(opts.get("has_touch"))
        self.wheels = not (self.engine == "webkit" and self.touch)
        self.ctx = browser(self.engine).new_context(**opts)
        if self.engine == "chromium":
            self.ctx.grant_permissions(["clipboard-read", "clipboard-write"])
        self.ctx.add_init_script(INIT)
        if campaign.init_script:
            self.ctx.add_init_script(campaign.init_script)
        self.page = self.ctx.new_page()
        self.console = []
        self.page.on("console", lambda m: self.console.append(m.text) if m.type == "error" else None)
        self.page.on("pageerror", lambda e: self.console.append("pageerror: %s" % e))
        self.cdp = None
        self.typed = ""
        self.sent = []
        self.state = {}
        self.page.goto(self.stack.url + "#/" + (campaign.store or "gluck") + "/" + MAIN)
        self.page.wait_for_selector(".zr-input", timeout=15000)
        self.base = len(self.stack.turns())
        campaign.start(self)

    @property
    def input(self):
        return self.page.locator(".zr-input")

    def stop(self):
        try:
            self.ctx.close()
        finally:
            self.stack.stop()

    def new_errors(self):
        found = list(self.console)
        found += self.page.evaluate("window.__fz.errors.concat(window.__fz.rejections)")
        return [e for e in found if not self.campaign.expected_error(e) and not (self.engine == "webkit" and IGNORED_VIEWPORT_KEY in e)]

    def draft(self, text):
        box = self.page.locator(".zr-input")
        if box.is_visible():
            box.fill(text)
        else:
            self.page.evaluate("""(t) => {
              const el = document.querySelector('.zr-input');
              Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, t);
              el.dispatchEvent(new Event('input', { bubbles: true }));
            }""", text)

    def submit(self):
        if self.profile == "desktop" and self.page.locator(".zr-input").is_visible():
            self.page.keyboard.press("Enter")
        else:
            self.page.locator(".zr-send").click(timeout=1500)

    def composer_text(self):
        return self.page.evaluate("document.querySelector('.zr-input') ? document.querySelector('.zr-input').value : null")

    def dom_turns(self, peek=False):
        return self.page.evaluate("""async ([peek, floor]) => {
          const seen = new Map();
          const grab = () => {
            for (const t of document.querySelectorAll('.nodi-turn')) {
              const n = Number(t.dataset.turn);
              if (seen.has(n)) continue;
              const said = t.querySelector('.nodi-said-text');
              seen.set(n, { no: n, said: said ? said.textContent : null,
                            prose: t.querySelectorAll('.nodi-prose').length, thinking: t.querySelectorAll('.nodi-thinking').length });
            }
          };
          const sc = document.querySelector('[data-zr-scroll]');
          if (!peek && sc) {
            sc.scrollTop = sc.scrollHeight;
            await new Promise((r) => setTimeout(r, 300));
          }
          grab();
          const reach = () => Math.ceil(sc.scrollHeight / (sc.clientHeight * 0.8)) + 20;
          for (let step = 0; !peek && sc && step < reach() && Math.min(...seen.keys()) > floor; step++) {
            const before = sc.scrollTop;
            sc.scrollTop = before - sc.clientHeight * 0.8;
            await new Promise((r) => setTimeout(r, 300));
            grab();
            if (sc.scrollTop === before) break;
          }
          if (!peek && sc) sc.scrollTop = sc.scrollHeight;
          return [...seen.values()];
        }""", [peek, self.base])

    def pit_facts(self):
        return self.page.evaluate("""() => {
          const pit = document.querySelector('.zr-pit');
          const grip = document.querySelector('.zr-pit-knob');
          return { open: !!pit && pit.getAttribute('role') === 'dialog', snap: pit ? pit.dataset.snap : null, dragging: !!(pit && pit.hasAttribute('data-dragging')),
                   grip: grip ? (grip.getAttribute('aria-expanded') === 'true') : null, inline: pit ? pit.getAttribute('style') || '' : '',
                   scrim: !!document.querySelector('.zr-pit-scrim[data-open]') };
        }""")

    def focus_facts(self):
        return self.page.evaluate("""() => {
          const a = document.activeElement;
          return { tag: a ? a.tagName : null, connected: !!(a && a.isConnected), inApp: !!(a && a.closest && a.closest('#app')), cls: a && typeof a.className === 'string' ? a.className : '' };
        }""")

    def aria(self):
        h = self.page.evaluate("location.hash")
        m = re.match(r"#/[^/]+/([0-9a-f]{32})", h)
        return m.group(1) if m else MAIN

    def navigated(self):
        self.moved = getattr(self, "moved", False) or self.aria() != MAIN
        return self.moved

    def settle(self, timeout=90.0):
        end = time.time() + timeout
        while time.time() < end:
            turns = self.stack.turns(self.aria())
            if all(t["sealed"] for t in turns):
                self.page.wait_for_timeout(250)
                if all(t["sealed"] for t in self.stack.turns(self.aria())):
                    return
            self.page.wait_for_timeout(100)
        raise Failure("settle", "the endpoint still had an open turn after %ds" % timeout)


CONTROL = [(0x0, 0x8), (0xb, 0x1f), (0x7f, 0x9f), (0xad, 0xad), (0x61c, 0x61c), (0x180e, 0x180e), (0x200b, 0x200f), (0x2028, 0x202e), (0x2060, 0x206f), (0xfeff, 0xfeff), (0xfff9, 0xfffb)]
STRICT = set()


def shown(text):
    out = []
    for ch in text:
        c = ord(ch)
        if any(lo <= c <= hi for lo, hi in CONTROL) and c not in (0x200c, 0x200d):
            out.append("U+%04X" % c)
        else:
            out.append(ch)
    return "".join(out)


PDF_BLOCK = re.compile(r"\n\n```pdf [^\n]*\n.*?\n```", re.S)


def norm(s):
    return re.sub(r"\s+", " ", s or "").strip()


def check_always(run):
    if run.stack.gateway is not None and run.stack.gateway.poll() is not None:
        tail = run.stack.gateway_log_text().strip().splitlines()
        raise Failure("gateway-died", "figaro-gateway exited %s: %s" % (run.stack.gateway.returncode, " | ".join(l.strip() for l in tail[-9:-3] if l.strip())[:300]))
    errs = run.new_errors()
    if errs:
        raise Failure("console-error", "; ".join(e[:300] for e in errs[:3]))
    app = run.page.evaluate("document.querySelector('#app') ? document.querySelector('#app').children.length : -1")
    if app < 1:
        raise Failure("blank-page", "#app has no children")
    f = run.focus_facts()
    if not f["connected"] or (f["tag"] not in ("BODY", "HTML") and not f["inApp"]):
        raise Failure("focus", "focus sits on %r (connected=%s, in app=%s)" % (f["tag"], f["connected"], f["inApp"]))
    p = run.pit_facts()
    if not p["dragging"] and p["inline"]:
        raise Failure("stuck-pit", "the drawer keeps an inline position with no drag: %r" % p["inline"])
    if p["open"] and p["snap"] not in ("half", "full", "closed"):
        raise Failure("stuck-pit", "pit snap %r" % p["snap"])
    if p["scrim"] and not p["open"]:
        raise Failure("stuck-pit", "a scrim without a pit")
    run.navigated()
    if run.campaign.extra_always:
        run.campaign.extra_always(run)
    turns = run.dom_turns(peek=True)
    nos = [t["no"] for t in turns if t["no"] is not None]
    if len(nos) != len(set(nos)):
        dup = sorted(n for n in set(nos) if nos.count(n) > 1)
        raise Failure("doubled-turn", "turn numbers drawn twice: %s" % dup)
    if nos != sorted(nos):
        raise Failure("turn-order", "turns drawn out of order: %s" % nos[-8:])
    truth = {t["id"]: t for t in run.stack.turns(run.aria())}
    ghost = [n for n in nos if n not in truth]
    if ghost:
        raise Failure("phantom-turn", "turns the endpoint never had: %s" % ghost)


def check_quiescent(run):
    if hasattr(run.campaign, "before_quiescent"):
        run.campaign.before_quiescent(run)
    run.settle()
    run.page.wait_for_timeout(300)
    check_always(run)
    got = run.composer_text()
    home = got is None and not re.match(r"#/[^/]+/[0-9a-f]{32}", run.page.evaluate("location.hash"))
    if run.campaign.tracks_composer and not home and got != run.typed:
        raise Failure("composer-text", "composer holds %s, typed %s" % (clip(got), clip(run.typed)))
    if not run.campaign.strict_sends:
        run.campaign.extra_quiescent(run)
        return
    truth = run.stack.turns(run.aria())
    drawn = {t["no"]: t for t in run.dom_turns() if t["no"] is not None}
    sent = run.stack.state()["sent"]
    mine = [t for t in truth if t["id"] > run.base]
    have = sorted([norm(PDF_BLOCK.sub("", t["inquiry"] or "")) for t in mine] + [norm(n["markdown"]) for t in mine for n in t["nodes"] if n["type"] == "steering"])
    want = sorted(norm(x["text"]) for x in sent)
    if not run.navigated() and have != want:
        raise Failure("endpoint-order", "the endpoint holds %d prompts as turns or steering, the page sent %d" % (len(have), len(want)))
    for t in [] if run.navigated() else mine:
        d = drawn.get(t["id"])
        if d is None:
            raise Failure("lost-turn", "turn %d (%s) is on the endpoint and not on the page" % (t["id"], clip(t["inquiry"], 40)))
        if d["said"] is not None and norm(d["said"]) != norm(shown(t["inquiry"])):
            raise Failure("inquiry-text", "turn %d reads %s, the endpoint has %s" % (t["id"], clip(d["said"], 60), clip(t["inquiry"], 60)))
        want_prose = sum(1 for n in t["nodes"] if n["type"] == "prose")
        want_think = sum(1 for n in t["nodes"] if n["type"] == "thinking")
        if d["prose"] != want_prose or d["thinking"] != want_think:
            raise Failure("turn-nodes", "turn %d draws %d prose and %d thinking, the endpoint has %d and %d" % (t["id"], d["prose"], d["thinking"], want_prose, want_think))
    if run.campaign.extra_quiescent:
        run.campaign.extra_quiescent(run)


def drag(page, cdp, x, dy, speed):
    """A finger drags the transcript by dy (negative reads older) at speed px/s, up to 80 percent of its height."""
    top, bottom = page.evaluate("(() => { const r = document.querySelector('[data-zr-scroll]').getBoundingClientRect(); return [r.top, r.bottom]; })()")
    room = (bottom - top) * 0.8
    finger = max(-room, min(room, -dy))
    y0 = top + (bottom - top) * (0.1 if finger > 0 else 0.9)
    span = abs(finger) / speed
    point = lambda y: {"type": "touchMove", "touchPoints": [{"x": x, "y": y, "id": 1}]}
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y0, "id": 1}]})
    t0 = time.monotonic()
    while True:
        k = min(1.0, (time.monotonic() - t0) / span) if span > 0 else 1.0
        cdp.send("Input.dispatchTouchEvent", point(y0 + finger * k))
        if k >= 1.0:
            break
        page.wait_for_timeout(16)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})


def fling(run, x, y, dy, speed):
    """Scroll the transcript by dy (negative reads older) at speed px/s; on a touch profile a finger drags it."""
    if run.touch:
        drag(run.page, run.cdp, x, dy, speed)
    else:
        run.cdp.send("Input.synthesizeScrollGesture", {"x": x, "y": y, "yDistance": -dy, "speed": speed, "gestureSourceType": "mouse"})


def clip(s, n=80):
    s = "" if s is None else str(s)
    return json.dumps(s if len(s) <= n else s[:n] + "...(%d chars)" % len(s), ensure_ascii=False)


class Campaign:
    name = ""
    step = 15
    profiles = ("phone", "desktop")
    engines = ("chromium", "webkit")
    needs_gateway = False
    needs_speech = False
    endpoint_flags = ()
    store = None
    init_script = None
    extra_quiescent = None
    extra_always = None
    tracks_composer = True
    strict_sends = True

    def start(self, run):
        pass

    def expected_error(self, text):
        return False

    def gen(self, rng, i):
        raise NotImplementedError

    def apply(self, run, action):
        raise NotImplementedError


def plan(campaign, seed, steps):
    rng = random.Random(seed)
    profile = rng.choice(campaign.profiles)
    return {"campaign": campaign.name, "seed": seed, "profile": profile, "actions": [campaign.gen(rng, i) for i in range(steps)]}


def execute(browser, bundle, campaign, profile, actions, gateway=None, check_every=1, strict=(), engine=None, tolerate=(), tolerated=None):
    STRICT.clear()
    STRICT.update(strict)
    run = Run(browser, bundle, campaign, profile, gateway, engine)
    step = -1
    try:
        for step, a in enumerate(actions):
            run.apply_count = step
            try:
                campaign.apply(run, a)
                if check_every and (step % check_every == 0):
                    check_always(run)
            except Failure as f:
                if f.invariant not in tolerate:
                    raise
                if tolerated is not None:
                    tolerated.append((step, f.invariant))
        step = len(actions)
        check_quiescent(run)
        return None
    except Failure as f:
        f.step = f.step if f.step is not None else step
        return f
    except Exception as e:
        f = Failure("action-threw", "%s at step %d (%s): %s" % (type(e).__name__, step, json.dumps(actions[step]) if 0 <= step < len(actions) else "-", str(e).splitlines()[0][:200] if str(e) else ""))
        f.step = step
        return f
    finally:
        run.stop()


def shrink(browser, bundle, campaign, profile, actions, invariant, gateway, budget_s=240, log=print, strict=(), engine=None):
    end = time.time() + budget_s
    runs = [0]

    def fails(candidate):
        if time.time() > end or not candidate:
            return False
        runs[0] += 1
        f = execute(browser, bundle, campaign, profile, candidate, gateway, strict=strict, engine=engine)
        return f is not None and f.invariant == invariant

    cur = list(actions)
    n = 2
    while len(cur) >= 2 and time.time() < end:
        size = max(1, len(cur) // n)
        chunks = [cur[i:i + size] for i in range(0, len(cur), size)]
        reduced = False
        for i in range(len(chunks)):
            comp = [a for j, c in enumerate(chunks) if j != i for a in c]
            if comp and fails(comp):
                cur = comp
                n = max(n - 1, 2)
                reduced = True
                break
        if not reduced:
            if n >= len(cur):
                break
            n = min(len(cur), n * 2)
    log("  shrunk %d -> %d actions in %d replays" % (len(actions), len(cur), runs[0]))
    return cur


def save_regression(directory, campaign, seed, profile, invariant, message, actions, owner="unassigned", status="open", strict=(), engine=None):
    os.makedirs(directory, exist_ok=True)
    path = os.path.join(directory, "%s-%s-%s.json" % (campaign.name, invariant, seed))
    with open(path, "w") as fh:
        doc = {"campaign": campaign.name, "seed": seed, "profile": profile}
        if engine:
            doc["engine"] = engine
        json.dump({**doc, "invariant": invariant, "message": message, "owner": owner, "status": status, "strict": sorted(strict), "actions": actions}, fh, indent=1, ensure_ascii=False)
        fh.write("\n")
    return path
