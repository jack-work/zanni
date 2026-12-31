import json
import os
import struct
import subprocess
import time
import urllib.parse
import urllib.request
import zlib

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAIN = "c0ffee01" * 4
STORE = "fixture"

FAKE_VISUAL_VIEWPORT = """
(() => {
  const target = new EventTarget();
  const state = { kb: 0, top: 0, scale: 1, auto: null, held: null, inner: null, hidden: false };
  const innerOf = Object.getOwnPropertyDescriptor(window, 'innerHeight') || Object.getOwnPropertyDescriptor(Window.prototype, 'innerHeight');
  const layout = () => innerOf.get.call(window);
  let innerFaked = false, hiddenFaked = false;
  const vv = {
    get width() { return innerWidth; },
    get height() { return state.held !== null ? state.held : state.scale === 1 ? layout() - state.kb : layout() / state.scale; },
    get offsetTop() { return state.top; },
    offsetLeft: 0, pageLeft: 0,
    get pageTop() { return state.top + scrollY; },
    get scale() { return state.scale; },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };
  Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
  const emit = () => { target.dispatchEvent(new Event('resize')); target.dispatchEvent(new Event('scroll')); };
  const typable = (n) => n && n.matches && n.matches('textarea, input, select');
  window.__kb = {
    state,
    open(kb, top) { state.kb = kb; state.top = top || 0; emit(); },
    close() { state.kb = 0; state.top = 0; emit(); },
    quiet(kb, top) { state.kb = kb; state.top = top || 0; },
    pinch(scale) { state.scale = scale; emit(); },
    follow(kb, top) { state.auto = { kb, top: top || 0 }; },
    hold() { state.held = vv.height; },
    holdAt(h) { state.held = h; },
    release() { state.held = null; },
    holdInner() {
      if (!innerFaked) { innerFaked = true; Object.defineProperty(window, 'innerHeight', { get() { return state.inner !== null ? state.inner : layout(); }, configurable: true }); }
      state.inner = layout();
    },
    releaseInner() { state.inner = null; },
    hide() {
      if (!hiddenFaked) {
        hiddenFaked = true;
        Object.defineProperty(document, 'visibilityState', { get() { return state.hidden ? 'hidden' : 'visible'; }, configurable: true });
        Object.defineProperty(document, 'hidden', { get() { return state.hidden; }, configurable: true });
      }
      state.hidden = true;
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      document.dispatchEvent(new Event('visibilitychange'));
    },
    show() {
      state.hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    },
  };
  document.addEventListener('focusin', (e) => { if (state.auto && typable(e.target)) setTimeout(() => window.__kb.open(state.auto.kb, state.auto.top), 30); });
  document.addEventListener('focusout', () => { if (state.auto) setTimeout(() => { if (!typable(document.activeElement)) window.__kb.close(); }, 30); });
})();
"""


HANG_MS = int(os.environ.get("FIGCHAT_HANG_MS", "120000"))


def png_mean(png):
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    pos, idat = 8, b""
    while pos < len(png):
        size, kind = struct.unpack(">I4s", png[pos : pos + 8])
        body = png[pos + 8 : pos + 8 + size]
        pos += 12 + size
        if kind == b"IHDR":
            w, h, _, ctype = struct.unpack(">IIBB", body[:10])
        elif kind == b"IDAT":
            idat += body
    raw = zlib.decompress(idat)
    bpp = {2: 3, 6: 4}[ctype]
    stride = w * bpp
    prev = bytearray(stride)
    total = [0, 0, 0]
    at = 0
    for _ in range(h):
        f = raw[at]
        line = bytearray(raw[at + 1 : at + 1 + stride])
        at += 1 + stride
        for k in range(stride):
            a = line[k - bpp] if k >= bpp else 0
            b = prev[k]
            c = prev[k - bpp] if k >= bpp else 0
            if f == 1:
                line[k] = (line[k] + a) & 255
            elif f == 2:
                line[k] = (line[k] + b) & 255
            elif f == 3:
                line[k] = (line[k] + ((a + b) >> 1)) & 255
            elif f == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[k] = (line[k] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        for px in range(w):
            for ch in range(3):
                total[ch] += line[px * bpp + ch]
        prev = line
    return [t / (w * h) for t in total]


SHOT_SHEET = "Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive of the Content Security Policy."


def shot(target, **options):
    """A screenshot of a page or locator, counted on its page: in WebKit each one injects a <style> the mock's CSP refuses (playwright screenshotter, syncAnimations)."""
    page = target if hasattr(target, "goto") else target.page
    page.shots = getattr(page, "shots", 0) + 1
    return target.screenshot(**options)


def admit_shots(pg, errors, log=print):
    """Removes at most one refusal of SHOT_SHEET per screenshot the row took, logs the count, and returns every other error."""
    refused = [e for e in errors if e == SHOT_SHEET]
    shots = getattr(pg, "shots", 0)
    pg.shots = 0
    assert len(refused) <= shots, "%d stylesheet refusals but only %d screenshots: a refusal the screenshots do not explain: %s" % (len(refused), shots, SHOT_SHEET)
    if shots or refused:
        log("     admitted %d screenshot style refusals (%d shots)" % (len(refused), shots))
    return [e for e in errors if e != SHOT_SHEET]


def shade(pg, x, y, size=6):
    return png_mean(shot(pg, clip={"x": x, "y": y, "width": size, "height": size}))


def rgb(css):
    return [float(v) for v in css[css.index("(") + 1 : css.index(")")].replace("/", ",").split(",")[:3]]


def until(pg, js, timeout=HANG_MS):
    end = time.time() + timeout / 1000.0
    last = None
    while time.time() < end:
        last = pg.evaluate(js)
        if last:
            return last
        pg.wait_for_timeout(50)
    raise AssertionError("timed out waiting for: %s (last %r)" % (js, last))


DRAFT = """(t) => {
  const el = document.querySelector('.zr-input');
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, t);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}"""


MOVING = """(on) => document.getAnimations().filter((a) => a.playState !== 'finished' && a.effect?.getComputedTiming().endTime !== Infinity && (!on || a.effect.target?.matches(on)))"""

STILL = """([ms, on]) => {
  const moving = %s;
  const still = window.__still = { over: false };
  let first = 0, calm = 0;
  const tick = () => {
    first ||= performance.now();
    calm = performance.now() - first >= ms && !moving(on).length ? calm + 1 : 0;
    if (calm < 2) requestAnimationFrame(tick);
    else still.over = true;
  };
  requestAnimationFrame(tick);
}""" % MOVING


def still(pg, ms=0, on=None):
    """Waits until the page has drawn for ms and no animation that ends (of the elements on, or any) is left. The time counts from the first frame:
    a page whose frames come late has not moved yet, however long the clock on the wall has run."""
    pg.evaluate(STILL, [ms, on])
    until(pg, "window.__still.over", HANG_MS)


def draft(pg, text):
    box = pg.locator(".zr-input")
    if box.is_visible():
        box.fill(text)
    else:
        pg.evaluate(DRAFT, text)


def voice_on(pg):
    pg.locator(".fw-status-name").focus()
    pg.keyboard.press("Enter")
    pg.wait_for_selector(".fw-menu .fw-voice")
    if pg.locator(".fw-voice").get_attribute("aria-pressed") != "true":
        pg.locator(".fw-voice").click()
    pg.keyboard.press("Escape")
    pg.wait_for_selector(".fw-menu", state="detached")
    pg.wait_for_selector(".fw[data-voice]")


def keystrokes(pg, count, gap=25):
    marks = []
    for i in range(count):
        t0 = time.perf_counter()
        pg.keyboard.type("abcdefghij"[i % 10])
        pg.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(0))))")
        marks.append((time.perf_counter() - t0) * 1000)
        pg.wait_for_timeout(gap)
    return marks


def quantile(xs, q):
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(q * len(xs)))]


class Endpoint:
    def __init__(self, bundle, step, fixture=None, orders=None, preload=None, store=None, work=None, **bench):
        env = dict(os.environ)
        if store:
            env["FIGCHAT_STORE"] = store
        if fixture:
            env["FIGCHAT_FIXTURE"] = fixture
        if work:
            env["FIGCHAT_WORK"] = work
        if orders:
            env["FIGCHAT_ORDERS"] = orders
        flags = [x for k, v in bench.items() for x in ("--" + k, str(v))]
        node = ["node", "-r", preload] if preload else ["node"]
        self.proc = subprocess.Popen(node + [os.path.join(root, "test", "figchat-server.js"), bundle, str(step)] + flags, stdout=subprocess.PIPE, text=True, env=env)
        self.port = int(self.proc.stdout.readline())
        self.base = "http://127.0.0.1:%d" % self.port
        self.url = self.base + "/chat/"

    def state(self):
        return json.load(urllib.request.urlopen(self.base + "/__state"))

    def get(self, path):
        return json.load(urllib.request.urlopen(self.base + path))

    def set_orders(self, root):
        req = urllib.request.Request(self.base + "/__orders", data=json.dumps(root).encode(), method="POST")
        urllib.request.urlopen(req).read()

    def hands_free(self, script):
        ready = {"type": "ready", "stop": {"text": "over and out", "source": "default"}}
        req = urllib.request.Request(self.base + "/__handsfree", data=json.dumps({"ready": ready, "events": [], **script}).encode(), method="POST")
        urllib.request.urlopen(req).read()

    def stop(self):
        self.proc.terminate()
        self.proc.wait()


def _png_rows(data):
    import struct
    import zlib

    assert data[:8] == b"\x89PNG\r\n\x1a\n", "not a png"
    pos, chunks, head = 8, [], None
    while pos < len(data):
        n, kind = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + n]
        if kind == b"IHDR":
            head = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT":
            chunks.append(body)
        pos += 12 + n
    w, h, depth, color, _, _, interlace = head
    assert depth == 8 and interlace == 0 and color in (2, 6), head
    bpp = 4 if color == 6 else 3
    raw = zlib.decompress(b"".join(chunks))
    stride = w * bpp
    rows, prev = [], bytearray(stride)
    for y in range(h):
        f = raw[y * (stride + 1)]
        cur = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        for i in range(stride):
            a = cur[i - bpp] if i >= bpp else 0
            b = prev[i]
            c = prev[i - bpp] if i >= bpp else 0
            if f == 1:
                cur[i] = (cur[i] + a) & 255
            elif f == 2:
                cur[i] = (cur[i] + b) & 255
            elif f == 3:
                cur[i] = (cur[i] + ((a + b) >> 1)) & 255
            elif f == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if pa <= pb and pa <= pc else (b if pb <= pc else c)
                cur[i] = (cur[i] + pr) & 255
        rows.append(cur)
        prev = cur
    return w, h, bpp, rows


def ink_offset(png, inset=7, threshold=90):
    w, h, bpp, rows = _png_rows(png)
    x0, y0, x1, y1 = inset, inset, w - inset, h - inset
    px = lambda x, y: rows[y][x * bpp:x * bpp + 3]
    corners = [px(x0, y0), px(x1 - 1, y0), px(x0, y1 - 1), px(x1 - 1, y1 - 1)]
    bg = [sorted(c[i] for c in corners)[1] for i in range(3)]
    xs, ys = [], []
    for y in range(y0, y1):
        for x in range(x0, x1):
            p = px(x, y)
            if sum(abs(p[i] - bg[i]) for i in range(3)) > threshold:
                xs.append(x)
                ys.append(y)
    if not xs:
        return None
    return ((min(xs) + max(xs) + 1) / 2 - w / 2, (min(ys) + max(ys) + 1) / 2 - h / 2, max(xs) - min(xs) + 1, max(ys) - min(ys) + 1)


def assert_centred(loc, what, tol=1.0, blank_ok=False):
    got = ink_offset(shot(loc, scale="css", caret="initial", animations="allow"))
    if got is None and blank_ok:
        return
    assert got is not None, "%s draws no glyph" % what
    assert abs(got[0]) <= tol and abs(got[1]) <= tol, "%s: the glyph's ink centre is %.1f,%.1f px off the centre (ink %dx%d)" % (what, got[0], got[1], got[2], got[3])



def read_aloud(pg, turn):
    msg = pg.locator(".nodi-turn[data-turn='%d'] .nodi-prose[data-settled]" % turn).last
    msg.scroll_into_view_if_needed()
    msg.click(position={"x": 4, "y": 4})
    b = pg.locator(".fw-msg-acts .fw-msg-act[data-action='read']")
    b.wait_for()
    b.click()


"""fw.chat and fw.place are not counted: a second load within a row finds where the first one was."""
LEAK_PROBE = """
(() => {
  const count = (f) => { try { return f(); } catch (e) { return -1; } };
  window.__leakAtStart = { local: count(() => localStorage.length), session: count(() => Object.keys(sessionStorage).filter((k) => k !== 'fw.chat' && k !== 'fw.place').length), cookie: count(() => document.cookie) };
  const live = { timeouts: new Set(), intervals: new Set(), frames: new Set(), audio: [] };
  const st = window.setTimeout, ct = window.clearTimeout, si = window.setInterval, ci = window.clearInterval;
  const rf = window.requestAnimationFrame, cf = window.cancelAnimationFrame;
  const asked = new Map();
  const site = () => (new Error().stack || '').split('\\n').slice(2, 4).map((l) => l.trim()).join(' < ');
  window.setTimeout = function (fn, ms, ...args) {
    if (typeof fn !== 'function') return st.call(window, fn, ms, ...args);
    const id = st.call(window, function () { live.timeouts.delete(id); asked.delete('t' + id); return fn.apply(this, arguments); }, ms, ...args);
    live.timeouts.add(id);
    asked.set('t' + id, site());
    return id;
  };
  window.clearTimeout = function (id) { live.timeouts.delete(id); asked.delete('t' + id); return ct.call(window, id); };
  window.setInterval = function (...a) { const id = si.apply(window, a); live.intervals.add(id); asked.set('i' + id, site()); return id; };
  window.clearInterval = function (id) { live.intervals.delete(id); asked.delete('i' + id); return ci.call(window, id); };
  window.__leakSites = () => ({ timeouts: [...live.timeouts].map((id) => asked.get('t' + id) || ''), intervals: [...live.intervals].map((id) => asked.get('i' + id) || ''), frames: [...live.frames].map((id) => asked.get(id) || '') });
  window.requestAnimationFrame = function (fn) {
    const id = rf.call(window, (t) => { live.frames.delete(id); asked.delete(id); fn(t); });
    live.frames.add(id);
    asked.set(id, (new Error().stack || '').split('\\n').slice(2, 4).map((l) => l.trim()).join(' < '));
    return id;
  };
  window.cancelAnimationFrame = function (id) { live.frames.delete(id); asked.delete(id); return cf.call(window, id); };
  window.__leakFrames = () => [...live.frames].map((id) => [id, asked.get(id) || '']);
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Real = window[name];
    if (!Real) continue;
    window[name] = class extends Real { constructor(...a) { super(...a); live.audio.push(this); } };
  }
  const sources = new Set();
  const Source = window.AudioScheduledSourceNode;
  if (Source) {
    const start = Source.prototype.start;
    Source.prototype.start = function (...a) {
      sources.add(this);
      this.addEventListener('ended', () => sources.delete(this), { once: true });
      return start.apply(this, a);
    };
  }
  window.__audioStates = () => live.audio.filter((a) => a.state !== 'closed').map((a) => a.state);
  window.__leakNow = () => ({ timeouts: live.timeouts.size, intervals: live.intervals.size, frames: live.frames.size,
    audio: live.audio.filter((a) => a.state !== 'closed').length,
    sources: [...sources].filter((n) => n.context.state !== 'closed').length,
    session: navigator.audioSession && navigator.audioSession.type !== 'auto' ? navigator.audioSession.type : '',
    media: [...document.querySelectorAll('audio, video')].filter((m) => !m.paused).length });
})();
"""

"""A page that is left writes down the chat it was in, by its address: so the address goes too."""
FORGET = """async () => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', location.pathname);
  const dbs = indexedDB.databases ? await indexedDB.databases() : [];
  for (const d of dbs) await new Promise((r) => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = () => r(); });
  if (self.caches) for (const k of await caches.keys()) await caches.delete(k);
  const regs = navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : [];
  for (const r of regs) await r.unregister();
  return { local: localStorage.length, session: sessionStorage.length,
    caches: self.caches ? (await caches.keys()).length : 0,
    workers: navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0,
    databases: dbs.map((d) => d.name) };
}"""


def once_per_page(pg):
    """A reused page drops each row's listeners when it is parked and takes each init script once."""
    on, add_init_script = pg.on, pg.add_init_script
    pg.row_listeners = []
    scripts = set()

    def row_on(event, fn):
        pg.row_listeners.append((event, fn))
        return on(event, fn)

    def init_once(script=None, path=None):
        text = script if script is not None else open(path).read()
        if text not in scripts:
            scripts.add(text)
            add_init_script(script=text)

    pg.on = row_on
    pg.add_init_script = init_once


class LeakError(AssertionError):
    def __init__(self, message, live):
        super().__init__(message)
        self.live = live


class Pages:
    """One context per device profile, a fresh page per row, and nothing carried from one row to the next.

    With FIGCHAT_PAGE_REUSE=1 a shared profile keeps one page, reset to about:blank between rows,
    so WebKit's web process exits once, at the end, instead of at every row."""

    def __init__(self, browser):
        self.browser = browser
        self.contexts = {}
        self.reuse = os.environ.get("FIGCHAT_PAGE_REUSE") == "1"
        self.idle = {}

    def page(self, key, options, scripts=(), shared=True):
        if shared and key in self.idle:
            pg = self.idle.pop(key)
            if options.get("viewport"):
                pg.set_viewport_size(options["viewport"])
            return pg
        ctx = self.contexts.get(key) if shared else None
        if ctx is None:
            ctx = self.browser.new_context(**options)
            ctx.set_default_timeout(HANG_MS)
            for s in (LEAK_PROBE,) + tuple(scripts):
                ctx.add_init_script(s)
            if shared:
                self.contexts[key] = ctx
        pg = ctx.new_page()
        pg.shared = shared
        pg.key = key
        if shared and self.reuse:
            once_per_page(pg)
        return pg

    def retire(self, pg, audio=0):
        ctx = pg.context
        start = pg.evaluate("window.__leakAtStart || null")
        left = pg.evaluate(FORGET) if pg.url.startswith("http") else None
        live = pg.evaluate("window.__leakNow ? window.__leakNow() : null")
        sites = pg.evaluate("window.__leakSites ? window.__leakSites() : null") if live and any(live.values()) else None
        states = pg.evaluate("window.__audioStates ? window.__audioStates() : []") if live is not None and live["audio"] else []
        if live is None and pg.url.startswith("http"):
            raise LeakError("LEAK PROBE MISSING: the page has no __leakNow, so no leak could be read", {})
        ctx.clear_cookies()
        ctx.clear_permissions()
        if pg.shared and self.reuse:
            pg.goto("about:blank")
            heard = {event for event, _ in pg.row_listeners} & {"pageerror", "console"}
            deaf = getattr(pg, "heard_errors", set()) - heard
            for event, fn in pg.row_listeners:
                pg.remove_listener(event, fn)
            pg.row_listeners = []
            pg.heard_errors = heard
            self.idle[pg.key] = pg
            assert not deaf, "DEAF: a reused page listened for %s on an earlier row but not on this one, so its 'no errors' would be vacuous" % sorted(deaf)
        else:
            pg.close()
            if not pg.shared:
                ctx.close()
            assert not ctx.pages or not pg.shared, "no page outlives its row: %s" % ctx.pages
        assert start is None or (start["local"] in (0, -1) and start["session"] in (0, -1) and start["cookie"] in ("", -1)), "the row began with state from an earlier one: %s" % start
        if live is not None and live["audio"] != audio:
            raise LeakError("LEAK: the row leaves %s AudioContexts open, not the %d it declares: %s; requested at %s" % (live["audio"], audio, live, sites), live)
        if live is not None and any(v for k, v in live.items() if k != "audio"):
            raise LeakError("LEAK: the row leaves live timers, frames, sources, media or an audio session claim behind: %s; requested at %s" % (live, sites), live)
        assert all(state == "suspended" for state in states), "a declared AudioContext is %s at idle, not suspended: it keeps the phone's audio hardware awake" % states
        assert left is None or (left["local"] == 0 and left["session"] == 0 and left["caches"] == 0 and left["workers"] == 0), "the row's storage is gone after it: %s" % left
        return {"start": start, "live": live, "left": left}

    def close(self):
        for ctx in self.contexts.values():
            ctx.close()
        print("     closed %s %s" % (self.browser.browser_type.name, time.strftime("%H:%M:%S")), flush=True)


LEAKS = {
    "a leaked setInterval": ("intervals", "() => { setInterval(() => {}, 1000); }"),
    "a playing media element": ("media", """async () => {
      if (!/Chrome/.test(navigator.userAgent)) {
        const a = document.createElement('audio');
        Object.defineProperty(a, 'paused', { get: () => false });
        document.body.appendChild(a);
        return 'reported playing';
      }
      const rate = 8000, n = rate, b = new DataView(new ArrayBuffer(44 + n));
      const put = (o, t) => [...t].forEach((ch, k) => b.setUint8(o + k, ch.charCodeAt(0)));
      put(0, 'RIFF'); b.setUint32(4, 36 + n, true); put(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
      b.setUint32(24, rate, true); b.setUint32(28, rate, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true); put(36, 'data'); b.setUint32(40, n, true);
      for (let k = 0; k < n; k++) b.setUint8(44 + k, 128);
      const a = document.createElement('audio'); a.muted = true; a.loop = true; a.src = URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
      document.body.appendChild(a);
      await Promise.race([a.play().catch(() => null), new Promise((r) => setTimeout(r, 3000))]);
      return !a.paused; }"""),
}


def prove_leak_check(pages, open_page, log=print):
    """Each injected leak must make Pages.retire fail; returns the failing lines."""
    lines = []
    for what, (count, js) in LEAKS.items():
        pg = open_page()
        pg.evaluate("Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))")
        pg.wait_for_timeout(500)
        log("fig at idle before %s: %s" % (what, pg.evaluate("window.__leakNow()")))
        pg.evaluate(js)
        try:
            pages.retire(pg)
        except LeakError as e:
            assert e.live.get(count, 0) >= 1, "%s was caught, but not by its own count %r: %s" % (what, count, e.live)
            line = str(e).splitlines()[0]
            log("leak check RED on %s (%s %d): %s" % (what, count, e.live[count], line))
            lines.append(line)
            continue
        raise AssertionError("the leak check let %s through" % what)
    return lines


def prove_shot_admission(pages, open_page, log=print):
    """The screenshot allowance admits exactly the refusals its screenshots cause: one shot admits its own, none admits none, an extra inline style fails."""
    webkit = pages.browser.browser_type.name == "webkit"
    def row(shots, inline):
        pg = open_page()
        heard = []
        pg.on("console", lambda m: heard.append(m.text) if m.type == "error" and "interactive-widget" not in m.text else None)
        pg.on("pageerror", lambda e: heard.append(str(e)))
        pg.shots = 0
        for _ in range(shots):
            shot(pg, clip={"x": 0, "y": 0, "width": 4, "height": 4})
        if inline:
            pg.evaluate("(() => { const s = document.createElement('style'); s.textContent = 'body {}'; document.head.appendChild(s); })()")
        pg.wait_for_timeout(300)
        try:
            rest = admit_shots(pg, heard, log)
            ok = not rest
        except AssertionError as e:
            rest, ok = [str(e).splitlines()[0]], False
        pages.retire(pg)
        return ok, rest, heard
    ok, rest, heard = row(1, False)
    assert ok and heard.count(SHOT_SHEET) == (1 if webkit else 0), "one screenshot gives exactly its own refusal in WebKit and none in Chromium: %s" % heard
    log("shot check ok: 1 shot, %d refusal admitted" % heard.count(SHOT_SHEET))
    ok, rest, heard = row(0, False)
    assert ok and not heard, "no screenshot, no refusal: %s" % heard
    log("shot check ok: 0 shots, 0 refusals")
    ok, rest, heard = row(0, True)
    assert not ok, "an inline style with no screenshot must fail the row: %s" % heard
    log("shot check RED on an inline style with no screenshot: %s" % rest)
    ok, rest, heard = row(1, True)
    assert not ok, "an inline style beside one screenshot must fail the row: %s" % heard
    log("shot check RED on one refusal more than the screenshots: %s" % rest)


def reusing(browser):
    """With FIGCHAT_PAGE_REUSE=1, a WebKit browser whose contexts and pages are shared per profile.

    Runners keep calling new_context, new_page and close as before; a page's close (or its
    context's) ends the row through end_row and parks the page for the next row of the same
    profile. A row that leaves AudioContexts open declares them: page.close(audio=1).
    Without the variable, or for another engine, the browser is returned unchanged."""
    if os.environ.get("FIGCHAT_PAGE_REUSE") != "1" or browser.browser_type.name != "webkit":
        return browser
    return _Reusing(browser)


def end_row(pages, pg, audio=0):
    """A runner's close on a reused page: the page leaves and comes back (fig's real flush), settles, then retires strictly with the AudioContexts the row declares."""
    if pg.url.startswith("http"):
        posts = away(pg)
        quiet = settle(pg)
        print("     end of row: away requested %s; settled after %d ms, drained %s" % (posts, quiet["waited_ms"], quiet["drained"]), flush=True)
    try:
        return pages.retire(pg, audio=audio)
    finally:
        print("     retired %s %s" % (pg.context.browser.browser_type.name, time.strftime("%H:%M:%S")), flush=True)


def synthetic_mic(ctx, audio, mic=None):
    """Gives a context's pages the microphone of test/handsfree-capture-rig.js, and with audio "fake" its audio engine:
    headless WebKit cannot start an audio device. Returns the query the page must be opened with; mic follows the rig's plan."""
    with open(os.path.join(root, "test", "handsfree-capture-rig.js")) as f:
        ctx.add_init_script(f.read())
    return "rig=" + urllib.parse.quote(json.dumps({"audio": audio} if mic is None else {"audio": audio, "mic": mic}))


def hands_usable(pg, ms=5000):
    """The drawer takes its tiles when it opens, so a row that wants the Hands-free tile waits for the offer first."""
    until(pg, "document.querySelector('.fw').dataset.handsUsable === ''", ms)


def close_declaring(target, audio=0):
    """Closes a runner's page or context, declaring the AudioContexts its row leaves open where the reuse proxy checks them."""
    if isinstance(target, _Profile) or getattr(target, "reused_close", False):
        return target.close(audio=audio)
    return target.close()


class _Reusing:
    def __init__(self, browser):
        self._browser = browser
        self._pages = Pages(browser)

    def __getattr__(self, name):
        return getattr(self._browser, name)

    def new_context(self, **options):
        return _Profile(self._pages, options)

    def new_page(self, **options):
        return _Profile(self._pages, options).new_page()

    def close(self):
        self._pages.close()
        self._browser.close()


class _Profile:
    def __init__(self, pages, options):
        self._pages = pages
        self._options = options
        self._scripts = []
        self._open = []

    def add_init_script(self, script=None, path=None):
        self._scripts.append(script if script is not None else open(path).read())

    def set_default_timeout(self, ms):
        pass

    def new_page(self):
        key = json.dumps(self._options, sort_keys=True, default=str) + "\0" + "\0".join(self._scripts)
        pg = self._pages.page(key, self._options, tuple(self._scripts))
        if not getattr(pg, "reused_close", False):
            pg.reused_close = True
            pages = self._pages
            pg.close = lambda audio=0, **_: None if pg in pages.idle.values() else end_row(pages, pg, audio)
        self._open.append(pg)
        return pg

    @property
    def pages(self):
        return [p for p in self._open if p not in self._pages.idle.values()]

    def close(self, audio=0, **_):
        for pg in self.pages:
            end_row(self._pages, pg, audio)
        self._open = []

    def __getattr__(self, name):
        if not self._open:
            raise AttributeError("a reused profile has no context until its first new_page; %s was asked for before it" % name)
        return getattr(self._open[-1].context, name)


SETTLES = ("timeouts", "intervals", "frames")


AWAY = """() => {
  const set = (hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  };
  set(true); document.dispatchEvent(new Event('visibilitychange'));
  set(false); document.dispatchEvent(new Event('visibilitychange'));
  set(true); window.dispatchEvent(new Event('pagehide'));
  set(false); window.dispatchEvent(new Event('pageshow'));
  delete document.hidden; delete document.visibilityState;
  return document.visibilityState;
}"""


def away(pg):
    """Hidden, visible, pagehide, pageshow, as a phone leaves and comes back: fig flushes its telemetry; the page ends visible. Returns the telemetry requests the page made meanwhile."""
    posts = []
    def heard(req):
        if "/v1/" in req.url or not req.url.startswith("http://127.0.0.1:"):
            posts.append(req.url)
    type(pg).on(pg, "request", heard)
    try:
        state = pg.evaluate(AWAY)
        pg.wait_for_timeout(300)
    finally:
        type(pg).remove_listener(pg, "request", heard)
    assert state == "visible", "the page is visible again after away: %s" % state
    stray = [u for u in posts if not u.startswith(("http://127.0.0.1:", "about:", "data:", "blob:"))]
    assert not stray, "a request left the mock during away: %s" % stray
    return posts


def settle(pg, cap_ms=2500, every_ms=50, quiet_ms=400):
    """Waits until fig has had no timer or frame live for quiet_ms, up to cap_ms; audio and media are left to the row and retire to judge.
    A drawer that shuts lets go of its forms a moment later, and each of them keeps one timer of a second."""
    first = pg.evaluate("window.__leakNow ? window.__leakNow() : null")
    if first is None:
        return {"waited_ms": 0, "drained": {}, "live": None}
    now, waited, quiet = first, 0, 0
    while quiet < quiet_ms and waited < cap_ms:
        pg.wait_for_timeout(every_ms)
        waited += every_ms
        now = pg.evaluate("window.__leakNow()")
        quiet = 0 if any(now[k] for k in SETTLES) else quiet + every_ms
    return {"waited_ms": waited, "drained": {k: first[k] - now[k] for k in first if isinstance(first[k], int) and first[k] > now[k]}, "live": now}


def sample_idle_frames(pg, idle_ms=3000, every_ms=100, for_ms=2000):
    """Lets fig idle, then samples pending animation frames: a loop shows as ever-new ids."""
    pg.wait_for_timeout(idle_ms)
    seen, counts, stacks = set(), [], {}
    for _ in range(for_ms // every_ms):
        frames = pg.evaluate("window.__leakFrames()")
        counts.append(len(frames))
        for fid, stack in frames:
            seen.add(fid)
            stacks[stack] = stacks.get(stack, 0) + 1
        pg.wait_for_timeout(every_ms)
    return {"pending per sample": counts, "distinct frame ids": len(seen), "requested from": stacks}
