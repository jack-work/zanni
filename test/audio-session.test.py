import atexit
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import FAKE_VISUAL_VIEWPORT, HANG_MS, MAIN, Door, draft, until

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

doors = []
atexit.register(lambda: [d.stop() for d in doors])
failures = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        failures.append(what)


def turns(pg):
    return pg.evaluate("Math.max(0, ...[...document.querySelectorAll('.nodi-turn')].map(t => Number(t.dataset.turn)))")


def run(p, setup):
    name = setup["name"]
    w, h = setup["viewport"]
    if setup["engine"] == "webkit":
        browser = p.webkit.launch()
        args = dict(p.devices[setup["device"]])
        args["viewport"] = {"width": w, "height": h}
        args["screen"] = {"width": w, "height": h}
    else:
        browser = p.chromium.launch(args=["--no-sandbox", "--autoplay-policy=no-user-gesture-required"])
        args = {"viewport": {"width": w, "height": h}, "device_scale_factor": setup.get("scale", 1), "is_mobile": setup["touch"], "has_touch": setup["touch"]}
    ctx = browser.new_context(**args)
    ctx.set_default_timeout(HANG_MS)
    ctx.add_init_script(SPY)
    ctx.add_init_script(FAKE_VISUAL_VIEWPORT)
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda x: errors.append(str(x)))
    d = Door(bundle, 12)
    doors.append(d)
    for step in fixture["steps"]:
        if step.get("speaks", setup["speaks"]) != setup["speaks"]:
            continue
        do = step["do"]
        if do == "load":
            pg.goto(d.url + "#/gluck/" + MAIN)
            until(pg, "!!document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'")
            until(pg, "!!document.querySelector('.nodi-prose[data-settled]')")
            pg.wait_for_timeout(300)
        elif do == "send":
            last = turns(pg)
            sent = len(d.state()["sent"])
            draft(pg, step["text"])
            pg.locator(".zr-send").click()
            until(pg, "document.querySelectorAll('.nodi-turn').length > 0 && Math.max(...[...document.querySelectorAll('.nodi-turn')].map(t => Number(t.dataset.turn))) > %d" % last)
            check(len(d.state()["sent"]) == sent + 1, "%s: %s: the door took the message" % (name, step["text"]))
        elif do == "away":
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
            pg.mouse.click(box["x"] + box["width"] - 8, box["y"] + box["height"] / 2)
            pg.wait_for_timeout(300)
        elif do in ("voice-on", "voice-off"):
            want = "true" if do == "voice-on" else "false"
            pg.locator(".zr-pit-knob").focus()
            pg.keyboard.press("Enter")
            pg.wait_for_selector(".zr-pit[role=dialog] .fw-voice")
            if pg.locator(".fw-voice").get_attribute("aria-pressed") != want:
                pg.locator(".fw-voice").click()
            pg.keyboard.press("Escape")
            pg.wait_for_selector(".zr-pit[role=dialog]", state="detached")
            pg.wait_for_timeout(300)
        elif do == "spoken":
            n = len(step["writes"])
            until(pg, "window.__audioSpy.writes.length >= %d" % n, timeout=20000)
        elif do == "drained":
            n = len(step["writes"])
            until(pg, "window.__audioSpy.writes.length >= %d" % n, timeout=60000)
        else:
            raise AssertionError("unknown step " + do)
        spy = pg.evaluate("window.__audioSpy")
        if "writes" in step:
            check(spy["writes"] == step["writes"], "%s: after %s the session writes are %s (%s)" % (name, do, step["writes"], spy["writes"]))
        for k, n in step.get("media", {}).items():
            check(spy[k] == n, "%s: after %s %s is %d (%d)" % (name, do, k, n, spy[k]))
    check(not errors, "%s: no page errors %s" % (name, errors))
    browser.close()


with sync_playwright() as p:
    for setup in fixture["setups"]:
        run(p, setup)

if failures:
    print("audio session: FAILED (%d failures)" % len(failures))
    sys.exit(1)
print("audio session: ok")
