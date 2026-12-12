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

from figchat_kit import MAIN, Door, until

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
    if (ctx.state === 'suspended') await ctx.resume();
    return out.stream;
  };
  window.__ac = [];
  window.__pulled = false;
  const Made = C;
  const Wrapped = function (opts) {
    const ctx = new Made(opts);
    window.__ac.push({ active: !!(navigator.userActivation && navigator.userActivation.isActive) });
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
    audioInTap: (window.__ac || []).map((a) => a.active),
    pulled: !!window.__pulled,
    turnText: [...document.querySelectorAll('.nodi-turn')].map((t) => t.textContent).join(' '),
  };
}"""

failures = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        failures.append(what)


def post(door, path, body):
    urllib.request.urlopen(urllib.request.Request(door.base + path, data=json.dumps(body).encode(), method="POST")).read()


def screen(pg, door):
    got = pg.evaluate(SCREEN)
    runs = door.state()["handsfree"]
    got["client"] = runs[-1]["client"] if runs else []
    got["sent"] = [t for r in runs for t in r["sent"]]
    got["turnHasSent"] = bool(got["sent"]) and got["sent"][-1] in got["turnText"]
    return got


def open_pit_row(pg, touch):
    pg.locator(".zr-pit-knob").focus()
    pg.keyboard.press("Enter")
    pg.wait_for_selector(".zr-pit[data-snap='half']")
    row = pg.locator(".fw-hands")
    row.scroll_into_view_if_needed()
    pg.wait_for_timeout(400)
    if touch:
        row.tap()
    else:
        row.click()
    pg.keyboard.press("Escape")


def step(pg, door, s, touch, setup, row):
    if s["do"] == "on":
        open_pit_row(pg, touch)
        pg.wait_for_selector(".fw-hands-free", timeout=STEP_MS)
        return True
    if s["do"] == "until":
        for _ in range(STEP_MS // 100):
            if screen(pg, door).get(s["key"]) == s["is"]:
                return True
            pg.wait_for_timeout(100)
        return False
    if s["do"] == "tap":
        sel = {"stop": '.zr-composer [aria-label="Stop hands-free"]', "clear": '.zr-composer [aria-label="Clear"]'}[s["what"]]
        (pg.tap if touch else pg.click)(sel)
        return True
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
        browser = engine.launch(args=["--autoplay-policy=no-user-gesture-required"] if setup["engine"] == "chromium" else [])
        for row in fixture["rows"]:
            name = "%s: %s" % (setup["name"], row["name"])
            door = Door(bundle, 15)
            try:
                if row["script"] is not None:
                    post(door, "/__handsfree", row["script"])
                ctx = browser.new_context(viewport=setup["viewport"], has_touch=setup["touch"], is_mobile=setup["touch"])
                ctx.add_init_script(FAKE_MIC)
                pg = ctx.new_page()
                errors = []
                pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto(door.url + "#/gluck/" + MAIN)
                until(pg, "document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'", STEP_MS)
                pg.wait_for_selector(".zr-composer .zr-input")
                pg.wait_for_timeout(500)
                done = True
                for i, s in enumerate(row["steps"]):
                    try:
                        done = step(pg, door, s, setup["touch"], setup, row)
                    except Exception as e:
                        done = False
                        print("     %s: %s" % (type(e).__name__, str(e).splitlines()[0]))
                    check(done, "%s: step %d %s" % (name, i + 1, json.dumps(s)))
                    if not done:
                        print("     screen:", json.dumps({k: v for k, v in screen(pg, door).items() if k != "turnText"})[:600])
                        break
                if done:
                    got = screen(pg, door)
                    want = dict(row["expect"])
                    lines = want.pop("lines_at_least", None)
                    if lines is not None:
                        check(got["lines"] >= lines, "%s: the box shows at least %d lines (%s)" % (name, lines, got["lines"]))
                    picked = {k: got.get(k) for k in want}
                    check(picked == want, "%s: %s" % (name, json.dumps(picked) if picked != want else "as expected"))
                check(not errors, "%s: no page errors %s" % (name, errors))
                ctx.close()
            finally:
                door.stop()
        browser.close()

if failures:
    print("hands-free: FAILED (%d failures)" % len(failures))
    sys.exit(1)
print("hands-free: ok")
