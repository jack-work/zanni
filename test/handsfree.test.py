"""Hands-free in the browser: the pit's Hands-free row, the composer as a read-only
multiline preview of the server's transcript, Stop and Clear, and what the mock
/stt/handsfree saw. Rows and setups: test/fixtures/handsfree-browser.json.
SHOTS=<dir> keeps a screenshot at every shot step."""
import json
import os
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import MAIN, Endpoint, hands_usable, reusing, until

bundle = os.path.abspath(sys.argv[1])
fixture = json.load(open(sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "handsfree-browser.json")))
SHOTS = os.environ.get("SHOTS")
STEP_MS = 30000

FAKE_MIC = """
(() => {
  const C = window.AudioContext || window.webkitAudioContext;
  const getUserMedia = async () => {
    const ctx = new C();
    const tone = ctx.createOscillator();
    const out = ctx.createMediaStreamDestination();
    tone.connect(out);
    tone.start();
    out.stream.getTracks().forEach((t) => window.__tracks.push(t));
    if (ctx.state === 'suspended') await ctx.resume();
    return out.stream;
  };
  window.__ac = [];
  window.__tracks = [];
  window.__hfs = [];
  const Socket = window.WebSocket;
  window.WebSocket = function (url, p) {
    const ws = p === undefined ? new Socket(url) : new Socket(url, p);
    if (/stt\/handsfree/.test(String(url))) window.__hfs.push(ws);
    (window.__urls = window.__urls || []).push(String(url).replace(/session=[^&]*/, ''));
    return ws;
  };
  window.WebSocket.prototype = Socket.prototype;
  Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  window.__pulled = false;
  const Made = C;
  const Wrapped = function (opts) {
    const ctx = new Made(opts);
    window.__ac.push({ active: !!(navigator.userActivation && navigator.userActivation.isActive), ctx });
    return ctx;
  };
  Wrapped.prototype = Made.prototype;
  window.AudioContext = Wrapped;
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode) window.__pulled = true;
    return connect.call(this, to, ...rest);
  };
  if (window.MediaDevices) Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { value: getUserMedia, configurable: true, writable: true });
  if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
})();
"""

SCREEN = """() => {
  const box = document.querySelector('.zr-composer .zr-input');
  const form = document.querySelector('.zr-composer');
  const hands = !!document.querySelector('.fw-hands-free');
  const lh = box ? parseFloat(getComputedStyle(box).lineHeight) : 0;
  const rule = document.querySelector('.fw-hands-rule');
  const note = document.querySelector('.fw-status-line[data-kind=note]');
  return {
    hands,
    preview: hands && box ? box.value : null,
    draft: !hands && box ? box.value : null,
    readOnly: box ? box.readOnly : null,
    send: document.querySelectorAll('.zr-composer .zr-send').length,
    stop: document.querySelectorAll('.zr-composer [aria-label="Stop hands-free"]').length,
    rule: rule ? rule.textContent : null,
    note: note ? note.textContent : null,
    lines: box && lh ? Math.round(box.clientHeight / lh * 10) / 10 : 0,
    previewLong: hands && !!box && box.value.length > 100,
    sideways: !!box && box.scrollWidth > box.clientWidth + 1,
    liveTracks: (window.__tracks || []).filter((t) => t.readyState === 'live').length,
    tracksMade: (window.__tracks || []).length,
    openSockets: (window.__hfs || []).filter((w) => w.readyState < 2).length,
    stored: Object.keys(localStorage).some((k) => (localStorage.getItem(k) || '').includes('half a thought') || (localStorage.getItem(k) || '').includes('is the tree pinned')),
    stopVisible: (() => {
      const b = document.querySelector('.zr-composer [aria-label="Stop hands-free"]');
      if (!b) return false;
      const r = b.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight && b.contains(document.elementFromPoint(x, y));
    })(),
    said: (document.querySelector('.fw-hands-said') || {}).textContent || '',
    focus: document.activeElement === box ? 'box' : !document.activeElement || document.activeElement === document.body ? 'body' : 'other',
    audioInTap: (window.__ac || []).map((a) => a.active),
    contexts: (window.__ac || []).map((a) => a.ctx.state),
    end: document.querySelector('.fw').dataset.handsEnd || '',
    handsState: document.querySelector('.fw').dataset.hands || '',
    placeholder: box ? box.placeholder : '',
    ends: Number(document.querySelector('.fw').dataset.handsEnds || 0),
    pulled: !!window.__pulled,
    turnText: [...document.querySelectorAll('.nodi-turn')].map((t) => t.textContent).join(' '),
  };
}"""

failures = []
MARK = {}


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        failures.append(what)


def post(endpoint, path, body):
    urllib.request.urlopen(urllib.request.Request(endpoint.base + path, data=json.dumps(body).encode(), method="POST")).read()


def screen(pg, endpoint):
    got = pg.evaluate(SCREEN)
    runs = endpoint.state()["handsfree"]
    got["client"] = runs[-1]["client"] if runs else []
    got["sent"] = [t for r in runs for t in r["sent"]]
    got["turnHasSent"] = bool(got["sent"]) and got["sent"][-1] in got["turnText"]
    got["zeros"] = runs[-1]["zeros"] if runs else 0
    got["framesSinceMark"] = (runs[-1]["frames"] if runs else 0) - MARK.get("frames", 0)
    got["flowing"] = got["framesSinceMark"] > 0
    says = endpoint.state().get("says", [])
    got["sayTurns"] = [t for r in says for t in r["say"]]
    got["sayCancels"] = sum(r["cancels"] for r in says)
    got["sayFollow"] = sorted(set(r["follow"] for r in says))
    return got


def tap_hands_free(pg, touch):
    hands_usable(pg)
    name = pg.locator(".fw-status-name")
    (name.tap if touch else name.click)()
    row = pg.locator(".fw-menu .fw-hands")
    row.wait_for()
    row.scroll_into_view_if_needed()
    pg.wait_for_timeout(400)
    if touch:
        row.tap()
    else:
        row.click()
    pg.wait_for_selector(".fw-menu", state="detached")


def step(pg, endpoint, s, touch, setup, row):
    if s["do"] == "on":
        tap_hands_free(pg, touch)
        pg.wait_for_selector(".fw-hands-free", timeout=STEP_MS)
        return True
    if s["do"] == "until":
        for _ in range(STEP_MS // 100):
            if screen(pg, endpoint).get(s["key"]) == s["is"]:
                return True
            pg.wait_for_timeout(100)
        return False
    if s["do"] == "tap":
        sel = {"stop": '.zr-composer [aria-label="Stop hands-free"]', "clear": '.zr-composer [aria-label="Clear"]', "stopreading": '.zr-composer [aria-label="Stop reading"]', "mute": '.zr-composer [aria-label="Mute"]', "unmute": '.zr-composer [aria-label="Unmute"]'}[s["what"]]
        (pg.tap if touch else pg.click)(sel)
        return True
    if s["do"] == "emit":
        post(endpoint, "/__handsfree/emit", s["frame"])
        return True
    if s["do"] == "mark":
        runs = endpoint.state()["handsfree"]
        MARK["frames"] = runs[-1]["frames"] if runs else 0
        return True
    if s["do"] == "wait":
        pg.wait_for_timeout(s["ms"])
        return True
    if s["do"] == "hash":
        to = s.get("to") or "#/gluck/" + endpoint.state()["ids"][s["aria"]]
        pg.evaluate("(h) => { location.hash = h; }", to)
        return True
    if s["do"] == "event":
        if s["what"] == "pagehide":
            pg.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }))")
        else:
            pg.evaluate("Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange'))")
        return True
    if s["do"] == "signout":
        urllib.request.urlopen(endpoint.base + "/__session?gone=1").read()
        urllib.request.urlopen(endpoint.base + "/__drop").read()
        return True
    if s["do"] == "forget":
        urllib.request.urlopen(endpoint.base + "/__forget?id=" + MAIN).read()
        return True
    if s["do"] == "drawer" and s["snap"] == "top":
        beside = pg.locator(".fw-beside [data-action=settings]")
        if beside.count():
            beside.click()
            pg.locator(".zr-pit-knob").focus()
        else:
            pg.locator(".zr-pit-knob").focus()
            pg.keyboard.press("Enter")
        for _ in range(3):
            pg.wait_for_timeout(400)
            pg.keyboard.press("ArrowUp")
        pg.wait_for_timeout(600)
        return pg.locator(".zr-pit[data-snap='half'], .zr-pit[data-snap='full']").count() == 1
    if s["do"] == "key":
        pg.locator('.zr-composer [aria-label="Stop hands-free"]').focus()
        pg.keyboard.press("Enter")
        return True
    if s["do"] == "drawer":
        pg.locator(".zr-pit-knob").focus()
        for _ in range(4):
            if pg.locator(".zr-pit[data-snap='%s']" % s["snap"]).count():
                break
            pg.keyboard.press("ArrowUp")
            pg.wait_for_timeout(500)
        return pg.locator(".zr-pit[data-snap='%s']" % s["snap"]).count() == 1
    if s["do"] == "shot":
        if SHOTS:
            pg.evaluate("document.activeElement && document.activeElement.blur()")
            pg.mouse.move(0, 0)
            pg.screenshot(path=os.path.join(SHOTS, "%s-%s.png" % (setup["name"], s["as"])))
        return True
    raise ValueError(s["do"])


with sync_playwright() as p:
    for setup in fixture["setups"]:
        engine = getattr(p, setup["engine"])
        browser = reusing(engine.launch(args=["--autoplay-policy=no-user-gesture-required"] if setup["engine"] == "chromium" else []))
        for row in fixture["rows"]:
            if setup["name"] not in row.get("setups", [setup["name"]]):
                continue
            name = "%s: %s" % (setup["name"], row["name"])
            endpoint = Endpoint(bundle, 15)
            try:
                if row["script"] is not None:
                    post(endpoint, "/__handsfree", row["script"])
                ctx = browser.new_context(viewport=setup["viewport"], has_touch=setup["touch"], is_mobile=setup["touch"])
                ctx.add_init_script(FAKE_MIC)
                pg = ctx.new_page()
                errors = []
                pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto(endpoint.url + "#/gluck/" + MAIN)
                until(pg, "document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'", STEP_MS)
                pg.wait_for_selector(".zr-composer .zr-input")
                pg.wait_for_timeout(500)
                done = True
                for i, s in enumerate(row["steps"]):
                    try:
                        done = step(pg, endpoint, s, setup["touch"], setup, row)
                    except Exception as e:
                        done = False
                        print("     %s: %s" % (type(e).__name__, str(e).splitlines()[0]))
                    check(done, "%s: step %d %s" % (name, i + 1, json.dumps(s)))
                    if not done:
                        got = screen(pg, endpoint)
                        print("     screen:", json.dumps({k: got.get(k) for k in ("handsState", "sayTurns", "sayFollow", "sayCancels", "sent", "zeros", "client", "note", "end")}))
                        print("     urls:", pg.evaluate("window.__urls"), "errors:", errors)
                        print("     more:", json.dumps({k: v for k, v in got.items() if k != "turnText"})[:600])
                        break
                if done:
                    got = screen(pg, endpoint)
                    want = dict(row["expect"])
                    want.update(row.get("expect_by_setup", {}).get(setup["name"], {}))
                    lines = want.pop("lines_at_least", None)
                    if lines is not None:
                        check(got["lines"] >= lines, "%s: the box shows at least %d lines (%s)" % (name, lines, got["lines"]))
                    picked = {k: got.get(k) for k in want}
                    check(picked == want, "%s: %s" % (name, json.dumps(picked) if picked != want else "as expected"))
                check(not errors, "%s: no page errors %s" % (name, errors))
                ctx.close()
            finally:
                endpoint.stop()
        browser.close()

if failures:
    print("hands-free: FAILED (%d failures)" % len(failures))
    sys.exit(1)
print("hands-free: ok")
