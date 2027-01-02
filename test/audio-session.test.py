import atexit
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import FAKE_VISUAL_VIEWPORT, MAIN, Endpoint, LeakError, Pages, away, draft, prove_leak_check, settle, until

bundle = os.path.abspath(sys.argv[1])
fixture = json.load(open(sys.argv[2]))["browser"]

SPY = """
(() => {
  const spy = window.__audioSpy = { writes: [], contexts: 0, elements: 0, mics: 0 };
  let type = 'auto';
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: {
    get type() { return type; },
    set type(v) { spy.writes.push(v); type = v; },
  } });
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Real = window[name];
    if (!Real) continue;
    window[name] = class extends Real { constructor(...a) { super(...a); spy.contexts++; } };
  }
  const make = Document.prototype.createElement;
  Document.prototype.createElement = function (tag, opts) {
    if (String(tag).toLowerCase() === 'audio') spy.elements++;
    return make.call(this, tag, opts);
  };
  const RealAudio = window.Audio;
  window.Audio = function (src) { spy.elements++; return new RealAudio(src); };
  const md = navigator.mediaDevices;
  if (md && md.getUserMedia) md.getUserMedia = () => { spy.mics++; return Promise.reject(new DOMException('denied', 'NotAllowedError')); };
  let hidden = false;
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => hidden ? 'hidden' : 'visible' });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  window.__away = (on, type, target) => { hidden = on; (target === 'window' ? window : document).dispatchEvent(new Event(type)); };
})();
"""

endpoints = []
atexit.register(lambda: [d.stop() for d in endpoints])
failures = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        failures.append(what)


def turns(pg):
    return pg.evaluate("Math.max(0, ...[...document.querySelectorAll('.nodi-turn')].map(t => Number(t.dataset.turn)))")


def step(pg, d, do, item):
    if do == "send":
        last = turns(pg)
        sent = len(d.state()["sent"])
        draft(pg, item["text"])
        pg.locator(".zr-send").click()
        until(pg, "document.querySelectorAll('.nodi-turn').length > 0 && Math.max(...[...document.querySelectorAll('.nodi-turn')].map(t => Number(t.dataset.turn))) > %d" % last)
        return len(d.state()["sent"]) == sent + 1
    if do == "away":
        for on, kind, target in ((True, "visibilitychange", "document"), (False, "visibilitychange", "document"), (True, "pagehide", "window"), (False, "pageshow", "window")):
            pg.evaluate("([on, kind, target]) => window.__away(on, kind, target)", [on, kind, target])
            pg.wait_for_timeout(100)
    elif do == "hide":
        pg.evaluate("window.__away(true, 'visibilitychange', 'document')")
        pg.wait_for_timeout(200)
    elif do == "show":
        pg.evaluate("window.__away(false, 'visibilitychange', 'document')")
        pg.evaluate("window.__away(false, 'pageshow', 'window')")
        pg.wait_for_timeout(300)
    elif do == "tap-idle":
        box = pg.locator(".fw-status").bounding_box() or {"x": 4, "y": 4, "width": 1, "height": 1}
        y = box["y"] + box["height"] / 2
        x = pg.evaluate("""([left, right, y]) => { let x = right; while (x > left && (document.elementFromPoint(x, y) || document.body).closest('a, button')) x -= 4; return x; }""", [box["x"] + 4, box["x"] + box["width"] - 8, y])
        assert not pg.evaluate("([x, y]) => !!(document.elementFromPoint(x, y) || document.body).closest('a, button')", [x, y]), "the status bar has a spot that does nothing"
        pg.mouse.click(x, y)
        pg.wait_for_timeout(300)
    elif do in ("voice-on", "voice-off"):
        want = "true" if do == "voice-on" else "false"
        pg.locator(".fw-status-name").focus()
        pg.keyboard.press("Enter")
        pg.wait_for_selector(".fw-menu .fw-voice")
        if pg.locator(".fw-voice").get_attribute("aria-pressed") != want:
            pg.locator(".fw-voice").click()
        pg.keyboard.press("Escape")
        pg.wait_for_selector(".fw-menu", state="detached")
        pg.wait_for_timeout(300)
    elif do == "idle":
        until(pg, "!document.querySelector('.fw[data-running]')", timeout=120000)
        pg.wait_for_timeout(300)
    elif do == "spoken":
        until(pg, "window.__audioSpy.writes.length >= %d" % len(item["writes"]), timeout=20000)
    elif do == "drained":
        until(pg, "window.__audioSpy.writes.length >= %d" % len(item["writes"]), timeout=60000)
    else:
        raise AssertionError("unknown step " + do)
    return True


def options(p, setup):
    w, h = setup["viewport"]
    if setup["engine"] == "webkit":
        args = dict(p.devices[setup["device"]])
        args["viewport"] = {"width": w, "height": h}
        args["screen"] = {"width": w, "height": h}
        return args
    return {"viewport": {"width": w, "height": h}, "device_scale_factor": setup.get("scale", 1), "is_mobile": setup["touch"], "has_touch": setup["touch"]}


AUDIO_LEAKS = (
    ("an audio session claim", "session", 0, "() => { navigator.audioSession.type = 'playback'; }"),
    ("a source node still playing", "sources", 0, "() => { const c = new OfflineAudioContext(1, 128, 24000); const o = c.createOscillator(); o.connect(c.destination); o.start(); }"),
)


def open_fig(pages, p, setup):
    pg = pages.page(setup["engine"], options(p, setup), (SPY, FAKE_VISUAL_VIEWPORT))
    pg.errors = []
    pg.on("pageerror", lambda x: pg.errors.append(str(x)))
    d = Endpoint(bundle, 12)
    endpoints.append(d)
    pg.goto(d.url + "#/gluck/" + MAIN)
    until(pg, "!!document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'")
    return pg, d


def prove_canaries(pages, p, setup):
    name = setup["name"]
    for line in prove_leak_check(pages, lambda: open_fig(pages, p, setup)[0], lambda line: print("     %s %s" % (name, line))):
        check(True, "%s: canary red: %s" % (name, line))
    for what, count, audio, js in AUDIO_LEAKS:
        pg, _ = open_fig(pages, p, setup)
        pg.evaluate("Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))")
        pg.wait_for_timeout(500)
        print("     %s fig at idle before %s: %s" % (name, what, pg.evaluate("window.__leakNow()")))
        pg.evaluate(js)
        try:
            pages.retire(pg, audio=audio)
        except LeakError as e:
            check(bool(e.live.get(count)), "%s: canary red on %s by its own count %s: %s" % (name, what, count, e.live))
            continue
        check(False, "%s: the leak check let %s through" % (name, what))


def run(p, setup):
    name = setup["name"]
    if setup["engine"] == "webkit":
        browser = p.webkit.launch()
    else:
        browser = p.chromium.launch(args=["--no-sandbox", "--autoplay-policy=no-user-gesture-required"])
    pages = Pages(browser)
    prove_canaries(pages, p, setup)
    for row in fixture["rows"]:
        if row.get("speaks", setup["speaks"]) != setup["speaks"]:
            continue
        label = "%s: %s" % (name, row["name"])
        if setup["engine"] == "webkit" and row.get("skip_webkit"):
            print("skip %s: %s" % (label, row["skip_webkit"]))
            continue
        pg, d = open_fig(pages, p, setup)
        until(pg, "!!document.querySelector('.nodi-prose[data-settled]')")
        pg.wait_for_timeout(300)
        before = len(d.state()["otel"])
        for item in row["steps"]:
            if item.get("speaks", setup["speaks"]) != setup["speaks"]:
                continue
            do = item["do"]
            posts = len(d.state()["otel"])
            check(step(pg, d, do, item), "%s: %s finished" % (label, do))
            if item.get("settles"):
                want = item["settles"]
                got = None
                for _ in range(50):
                    got = pg.evaluate("({ sources: window.__leakNow().sources, context: (window.__audioStates() || [])[0] || '' })")
                    if got["sources"] == want["sources"] and got["context"] == want["context"]:
                        break
                    pg.wait_for_timeout(50)
                check(got == want, "%s: after %s the reply drains and the AudioContext rests (%s)" % (label, do, got))
            if item.get("flushes"):
                for _ in range(150):
                    if len(d.state()["otel"]) > posts:
                        break
                    pg.wait_for_timeout(100)
                sent = len(d.state()["otel"]) - posts
                timed = posts - before
                check(sent >= 1 or timed >= 1, "%s: %s flushes telemetry to the mock endpoint (%d posts, %d by the timer before)" % (label, do, sent, timed))
            spy = pg.evaluate("window.__audioSpy")
            if "writes" in item:
                check(spy["writes"] == item["writes"], "%s: after %s the session writes are %s (%s)" % (label, do, item["writes"], spy["writes"]))
            for k, n in item.get("media", {}).items():
                check(spy[k] == n, "%s: after %s %s is %d (%d)" % (label, do, k, n, spy[k]))
        check(pg.evaluate("document.visibilityState") == "visible", "%s: the page is visible before it is retired" % label)
        away(pg)
        sites = pg.evaluate("window.__leakSites ? window.__leakSites() : null")
        settled = settle(pg)
        gone = {k: v for k, v in (sites or {}).items() if v and not settled["live"].get(k)}
        print("     %s settled after %d ms; drained %s at %s; still live %s" % (label, settled["waited_ms"], settled["drained"], gone, {k: v for k, v in settled["live"].items() if v}))
        audio = pg.evaluate("window.__leakNow ? window.__leakNow().audio : 0")
        try:
            got = pages.retire(pg, audio=row.get("audio", 0))
            check(True, "%s: retired clean %s" % (label, got["live"]))
        except AssertionError as e:
            check(False, "%s: %s (open AudioContexts %d)" % (label, e, audio))
        check(not pg.errors, "%s: no page errors %s" % (label, pg.errors))
        d.stop()
        endpoints.remove(d)
    pages.close()
    browser.close()


with sync_playwright() as p:
    for setup in fixture["setups"]:
        run(p, setup)

if failures:
    print("audio session: FAILED (%d failures)" % len(failures))
    sys.exit(1)
print("audio session: ok")
