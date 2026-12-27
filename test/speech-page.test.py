"""The speech page (?speech) in Chromium and WebKit at phone size, against the wire of its plan.
Setups, words and texts: test/fixtures/speech-page.json. SHOTS=<dir> keeps pictures of both sides, light and dark."""
import atexit
import io
import json
import os
import re
import resource
import signal
import struct
import subprocess
import sys
import time
import traceback
import wave
from urllib.parse import parse_qs, urlsplit

resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import Door, synthetic_mic, until

here = os.path.dirname(os.path.abspath(__file__))
bundle = os.path.abspath(sys.argv[1])
fixture = json.load(open(sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, "fixtures", "speech-page.json")))
SHOTS = os.environ.get("SHOTS")
SAID = fixture["said"]
TEXT = "".join(t["of"] * t["times"] + t["end"] for t in fixture["text"])

PROBE = """() => {
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective));
  window.__taps = { microphone: [], element: [] };
  const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  const asked = (c) => { window.__taps.microphone.push(window.event ? window.event.type : 'none'); return ask(c); };
  Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { value: asked, configurable: true, writable: true });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } });
  window.__visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__visibility });
  window.__elements = [];
  const fake = !!window.__fakeAudio;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    window.__taps.element.push(window.event ? window.event.type : 'none');
    if (!window.__elements.includes(this)) window.__elements.push(this);
    if (!fake) return play.call(this);
    this.__on = true;
    return Promise.resolve();
  };
  if (fake) {
    const from = new WeakMap();
    Object.defineProperty(HTMLMediaElement.prototype, 'src', { configurable: true, get() { return from.get(this) || ''; }, set(v) { from.set(this, String(v)); } });
    HTMLMediaElement.prototype.load = function () { setTimeout(() => this.dispatchEvent(new Event('loadedmetadata')), 0); };
  }
  const pause = HTMLMediaElement.prototype.pause;
  HTMLMediaElement.prototype.pause = function () { this.__on = false; return pause.call(this); };
}"""

STATE = """() => {
  const el = window.__elements[0];
  return {
    live: window.__tracks.filter((t) => t.readyState === 'live').length,
    made: window.__tracks.length,
    session: navigator.audioSession.type,
    taps: window.__taps,
    csp: window.__csp,
    element: el ? { src: el.src, rate: el.playbackRate, pitch: el.preservesPitch, on: window.__fakeAudio ? !!el.__on : !el.paused } : null,
    wide: document.documentElement.scrollWidth,
    note: [...document.querySelectorAll('.sp-panel:not([hidden]) .sp-note')].map((n) => n.textContent).join(''),
    words: (document.querySelector('.sp-words') || {}).textContent,
    pale: (document.querySelector('.sp-pale') || {}).textContent || '',
    start: (() => { const part = document.querySelector('.sp-part[aria-current]'); return part ? Math.round(part.getBoundingClientRect().top - part.closest('.sp-body').getBoundingClientRect().top) : null; })(),
    part: [...document.querySelectorAll('.sp-part')].findIndex((n) => n.hasAttribute('aria-current')),
    small: [...document.querySelectorAll('.sp-panel:not([hidden]) :is(button, select), .sp-sides button')].filter((n) => n.getBoundingClientRect().height < 44).map((n) => n.textContent),
    outside: [...document.querySelectorAll('.sp-panel:not([hidden]) :is(button:not(.sp-part), select)')].filter((n) => { const r = n.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.bottom > innerHeight; }).map((n) => n.textContent),
  };
}"""


def wav(seconds, rate):
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        n = int(seconds * rate)
        w.writeframes(struct.pack("<%dh" % n, *[(i * 211) % 8000 - 4000 for i in range(n)]))
    return out.getvalue()


class Wire:
    """The service of the plan: sockets are kept in order, and a row makes each one speak."""

    def __init__(self, page, connected):
        self.page = page
        self.words = []
        self.voices = []
        self.posts = []
        self.clips = []
        answer = lambda body: lambda r: r.fulfill(json=body) if connected else r.fulfill(status=404, body="404 page not found")
        page.route(re.compile(r"/audio/speech/limits"), answer(fixture["limits"]))
        page.route(re.compile(r"/audio/speech/voices"), answer(fixture["voices"]))
        page.route(re.compile(r"/audio/speech/clip/"), self.clip)
        page.route(re.compile(r"/stt/speech/file"), self.post)
        page.route_web_socket(re.compile(r"/chat/(stt|audio)/.*(stream|tts)\?"), self.socket)

    def clip(self, route):
        self.clips.append(urlsplit(route.request.url).path.rsplit("/", 1)[1])
        route.fulfill(content_type="audio/wav", body=wav(8, 24000))

    def post(self, route):
        self.posts.append(route.request.headers.get("content-type"))
        route.fulfill(json={"text": SAID["last"], "duration_ms": 3000, "audio_id": "202612-0"})

    def socket(self, ws):
        line = {"ws": ws, "url": urlsplit(ws.url), "query": parse_qs(urlsplit(ws.url).query), "sizes": [], "sound": 0, "text": "", "said": []}
        (self.voices if line["url"].path.endswith("/tts") else self.words).append(line)

        def hear(message):
            if isinstance(message, bytes):
                line["sizes"].append(len(message))
                line["sound"] += sum(1 for b in message if b)
                return
            frame = json.loads(message)
            line["text"] += frame.get("text", "")
            line["said"].append(frame.get("type") or ("end" if frame.get("end") else "text"))

        ws.on_message(hear)

    def tell(self, line, **frame):
        line["ws"].send(json.dumps(frame))

    def make(self, line, audio_id):
        pcm = wav(fixture["seconds"], 24000)[44:]
        for at in range(0, len(pcm), 9600):
            line["ws"].send(pcm[at:at + 9600])
        if audio_id:
            self.stored(line, audio_id)

    def stored(self, line, audio_id):
        self.tell(line, audio_id=audio_id)
        line["ws"].close(code=1000)


def eventually(page, what, test, seconds=8):
    end = time.time() + seconds
    while time.time() < end:
        if test():
            return
        page.wait_for_timeout(50)
    raise AssertionError("never: %s; page %s" % (what, json.dumps(page.evaluate(STATE))))


def tap(page, name):
    page.locator(".sp-panel:not([hidden]), .sp-sides").get_by_role("button", name=name, exact=True).first.tap()


def closed(page, wire):
    s = page.evaluate(STATE)
    assert s["live"] == 0 and s["session"] == "auto", ("the microphone is still open", s)


def recording(page, wire):
    tap(page, "Record")
    eventually(page, "a line for the words", lambda: wire.words)
    line = wire.words[-1]
    wire.tell(line, type="ready")
    eventually(page, "sound on the line", lambda: len(line["sizes"]) > 5)
    return line


def shoot(page, setup, name):
    if not SHOTS:
        return
    for scheme in ("light", "dark"):
        page.emulate_media(color_scheme=scheme)
        page.wait_for_timeout(150)
        page.screenshot(path=os.path.join(SHOTS, "%s-%s-%s.png" % (setup["engine"], name, scheme)))


def fits(page):
    s = page.evaluate(STATE)
    assert s["wide"] <= page.viewport_size["width"] and not s["small"] and not s["outside"], ("layout", s["wide"], s["small"], s["outside"])


def listen_live(page, wire, setup):
    line = recording(page, wire)
    assert line["url"].path == "/chat/stt/speech/stream" and "aria" not in line["query"], line["url"]
    assert page.evaluate(STATE)["session"] == "play-and-record"
    wire.tell(line, type="final", text=SAID["firm"], offset_ms=0, duration_ms=900)
    wire.tell(line, type="partial", text=SAID["pale"], offset_ms=900)
    eventually(page, "pale words", lambda: page.evaluate(STATE)["pale"].strip() == SAID["pale"])
    ink = page.evaluate("[getComputedStyle(document.querySelector('.sp-words')).color, getComputedStyle(document.querySelector('.sp-pale')).color]")
    assert ink[0] != ink[1], ink
    fits(page)
    shoot(page, setup, "listen")
    tap(page, "Stop")
    eventually(page, "the end is said", lambda: line["said"] == ["end"])
    closed(page, wire)
    wire.tell(line, type="done", text=SAID["last"], audio_id="202612-1", duration_ms=1500)
    eventually(page, "the last words", lambda: page.evaluate(STATE)["words"] == SAID["last"])
    tap(page, "Copy")
    until(page, "window.__copied === %s" % json.dumps(SAID["last"]))
    assert all(2 <= n <= 6400 and n % 2 == 0 for n in line["sizes"]) and line["sound"] > 1000, (line["sizes"][:9], line["sound"])
    assert page.evaluate(STATE)["taps"]["microphone"] == ["click"], page.evaluate(STATE)["taps"]


def nothing_connected(page, wire, setup):
    eventually(page, "listening says so", lambda: page.evaluate(STATE)["note"] == "Listening is not connected yet.")
    assert page.get_by_role("button", name="Record", exact=True).is_disabled()
    assert page.get_by_role("button", name="Open a recording", exact=True).is_disabled()
    tap(page, "Speak")
    assert page.evaluate(STATE)["note"] == "Reading aloud is not connected yet."
    assert page.get_by_role("button", name="Play", exact=True).is_disabled()
    assert not wire.words and not wire.voices
    fits(page)


def listen_hidden(page, wire, setup):
    line = recording(page, wire)
    wire.tell(line, type="final", text=SAID["firm"], offset_ms=0)
    eventually(page, "firm words", lambda: SAID["firm"] in page.evaluate(STATE)["words"])
    page.evaluate("window.__visibility = 'hidden'; document.dispatchEvent(new Event('visibilitychange'))")
    eventually(page, "the end is said", lambda: line["said"] == ["end"])
    closed(page, wire)
    wire.tell(line, type="done", text=SAID["firm"])
    eventually(page, "why it stopped", lambda: "page was hidden" in page.evaluate(STATE)["note"])
    assert page.evaluate(STATE)["words"] == SAID["firm"]


def listen_lost(page, wire, setup):
    line = recording(page, wire)
    wire.tell(line, type="partial", text=SAID["pale"], offset_ms=0)
    eventually(page, "pale words", lambda: page.evaluate(STATE)["pale"])
    line["ws"].close(code=1011)
    eventually(page, "the loss is told", lambda: "connection was lost" in page.evaluate(STATE)["note"])
    assert page.evaluate(STATE)["words"] == SAID["pale"]
    closed(page, wire)


def float_wav(seconds, rate):
    n = int(seconds * rate)
    sound = struct.pack("<%df" % n, *[((i * 211) % 8000 - 4000) / 32768 for i in range(n)])
    return b"RIFF" + struct.pack("<I", 36 + len(sound)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 3, 1, rate, rate * 4, 4, 32) + b"data" + struct.pack("<I", len(sound)) + sound


def listen_decoded(page, wire, setup):
    listen_wav(page, wire, setup, float_wav(fixture["wav_seconds"], 44100))


def listen_wav(page, wire, setup, sound=None):
    page.set_input_files("input[type=file]", {"name": "pier.wav", "mimeType": "audio/wav", "buffer": sound or wav(fixture["wav_seconds"], 44100)})
    eventually(page, "a line for the words", lambda: wire.words, 15)
    line = wire.words[-1]
    wire.tell(line, type="ready")
    eventually(page, "the whole file and its end", lambda: line["said"] == ["end"], 15)
    want = fixture["wav_seconds"] * 32000
    assert abs(sum(line["sizes"]) - want) <= 64 and max(line["sizes"]) <= 6400 and line["sound"] > want / 4, (sum(line["sizes"]), want, line["sound"])
    wire.tell(line, type="done", text=SAID["last"])
    eventually(page, "the words", lambda: page.evaluate(STATE)["words"] == SAID["last"])
    assert page.evaluate(STATE)["made"] == 0 and not wire.posts


def listen_m4a(page, wire, setup):
    page.set_input_files("input[type=file]", {"name": "pier.m4a", "mimeType": "audio/x-m4a", "buffer": bytes(2000)})
    eventually(page, "the words", lambda: page.evaluate(STATE)["words"] == SAID["last"])
    assert wire.posts == ["audio/mp4"] and not wire.words, wire.posts


def speak(page, wire, setup):
    tap(page, "Speak")
    eventually(page, "the voices", lambda: page.locator(".sp-pick select option").count() > 3)
    paint = page.evaluate("[...document.querySelectorAll('.sp-pick select, .sp-text')].map((n) => getComputedStyle(n).backgroundColor)")
    assert len(paint) == 3 and len(set(paint)) == 1, ("the pickers wear the page's colour", paint)
    page.locator(".sp-text").fill(TEXT)
    fits(page)
    tap(page, "Play")
    eventually(page, "the first part asked", lambda: len(wire.voices) == 1 and wire.voices[0]["said"] == ["text", "end"])
    assert page.locator(".sp-part").count() == 3, page.locator(".sp-part").count()
    first = wire.voices[0]
    assert first["query"]["voice"] == ["en-US-AvaMultilingualNeural"] and first["query"]["format"] == ["pcm"], first["query"]
    wire.make(first, None)
    eventually(page, "live sound", lambda: page.evaluate(STATE)["note"] == "")
    page.wait_for_timeout(300)
    assert len(wire.voices) == 1, "the next part is asked only when this one is made"
    assert page.evaluate(STATE)["session"] == "playback"
    wire.stored(first, "202612-a")
    eventually(page, "the second part asked", lambda: len(wire.voices) == 2 and wire.voices[1]["said"] == ["text", "end"])
    wire.make(wire.voices[1], "202612-b")
    eventually(page, "the second part from its stored sound", lambda: page.evaluate(STATE)["part"] == 1 and (page.evaluate(STATE)["element"] or {}).get("src", "").split("?")[0].endswith("/audio/speech/clip/202612-b"))
    eventually(page, "the third part asked", lambda: len(wire.voices) == 3)
    assert page.evaluate(STATE)["element"]["on"], page.evaluate(STATE)
    page.locator(".sp-part").nth(2).tap()
    eventually(page, "a jump into part three", lambda: page.evaluate(STATE)["part"] == 2)
    assert not page.evaluate(STATE)["element"]["on"], "the stored sound stops at the jump"
    eventually(page, "the start of part three at the top", lambda: abs(page.evaluate(STATE)["start"]) <= 1)
    assert len(wire.voices) == 3, "the part already asked is not asked twice"
    wire.make(wire.voices[2], None)
    eventually(page, "part three live", lambda: page.evaluate(STATE)["note"] == "")
    shoot(page, setup, "speak")
    page.locator(".sp-pick-speed select").select_option("1.5")
    wire.stored(wire.voices[2], "202612-c")
    eventually(page, "the speed on stored sound", lambda: page.evaluate(STATE)["element"]["src"].split("?")[0].endswith("202612-c") and page.evaluate(STATE)["element"]["rate"] == 1.5)
    assert page.evaluate(STATE)["element"]["pitch"] and page.evaluate(STATE)["element"]["on"], page.evaluate(STATE)
    tap(page, "Stop")
    s = page.evaluate(STATE)
    assert not s["element"]["on"] and s["session"] == "auto", s
    assert s["taps"]["element"][0] == "click", s["taps"]
    joined = " ".join(" ".join(v["text"].split()) for v in wire.voices)
    assert joined == " ".join(TEXT.split()), "the three parts are the text"
    fits(page)


def fig_untouched(page, wire, setup):
    assert page.locator(".sp").count() == 0 and page.locator(".fw").count() == 1
    assert "sp-html" not in page.evaluate("document.documentElement.className")
    assert not wire.words and not wire.voices


ROWS = [
    ("live words, copy, one tap", listen_live, True, "speech"),
    ("both sides say it when nothing is connected", nothing_connected, False, "speech"),
    ("a hidden page", listen_hidden, True, "speech"),
    ("a lost connection", listen_lost, True, "speech"),
    ("an M4A goes whole", listen_m4a, True, "speech"),
    ("three parts, a jump, a speed, stop", speak, True, "speech="),
    ("fig without the word", fig_untouched, True, "x=1"),
    ("a WAV is read here and streamed", listen_wav, True, "speech"),
    ("a recording only the browser can decode", listen_decoded, True, "speech"),
]
ROW_SECONDS = 30


def clock():
    return time.strftime("%H:%M:%S", time.gmtime())


def run_row(p, setup, name, row, connected, query):
    print("row    %s %s %s" % (clock(), setup["engine"], name), flush=True)
    browser = getattr(p, setup["engine"]).launch()
    context = browser.new_context(viewport={"width": setup["width"], "height": setup["height"]}, has_touch=True, device_scale_factor=2)
    rig = synthetic_mic(context, setup["audio"])
    context.add_init_script("(%s)()" % PROBE)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("crash", lambda _: errors.append("the page crashed"))
    wire = Wire(page, connected)
    t0 = time.time()
    try:
        page.goto(URL + "?" + query + "&" + rig)
        page.wait_for_selector(".fw" if row is fig_untouched else ".sp")
        page.wait_for_timeout(200)
        row(page, wire, setup)
        csp = [x for x in page.evaluate("window.__csp") if not (SHOTS and x.startswith("style-src"))]
        assert not errors and not csp, (errors, csp)
    except Exception as e:
        print("FAIL %s: %s: %s" % (setup["engine"], name, str(e)[:900]), flush=True)
        traceback.print_exc(limit=-2)
        if SHOTS:
            try:
                page.screenshot(path=os.path.join(SHOTS, "FAIL-%s-%s.png" % (setup["engine"], re.sub(r"\W+", "-", name))), timeout=5000)
            except Exception as gone:
                print("     no picture: %s" % str(gone).splitlines()[0], flush=True)
        return 1
    else:
        print("ok   %s: %s (%.1f s)" % (setup["engine"], name, time.time() - t0), flush=True)
        return 0
    finally:
        page.close()
        context.close()
        browser.close()
        print("closed %s %s" % (setup["engine"], clock()), flush=True)


def alone(url, what, *which):
    """Each row has a process group and a browser of its own, so a crash or a hang ends that row and nothing else."""
    child = subprocess.Popen([sys.executable, __file__, bundle, sys.argv[2], url, *map(str, which)], start_new_session=True)
    try:
        code = child.wait(ROW_SECONDS)
    except subprocess.TimeoutExpired:
        code = "over %d s" % ROW_SECONDS
    try:
        os.killpg(child.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    child.wait()
    if code not in (0, 1):
        print("FAIL %s: %s" % (what, code), flush=True)
    return code != 0


if len(sys.argv) > 3:
    URL, at, n = sys.argv[3], int(sys.argv[4]), int(sys.argv[5])
    p = sync_playwright().start()
    code = 1
    try:
        code = run_row(p, fixture["setups"][at], *ROWS[n])
    except Exception as e:
        print("%s %s: %s" % ("FAIL", ROWS[n][0], str(e).splitlines()[0]), flush=True)
    p.stop()
    sys.exit(code)

if SHOTS:
    os.makedirs(SHOTS, exist_ok=True)
door = Door(bundle, 12)
atexit.register(door.stop)
failed = 0
for at, setup in enumerate(fixture["setups"]):
    for n, row in enumerate(ROWS):
        if row[1] is listen_decoded and setup["audio"] == "fake":
            print("skip %s: %s: NOT SEEN, real media ends headless WebKit" % (setup["engine"], row[0]), flush=True)
            continue
        failed += alone(door.url, "%s: %s" % (setup["engine"], row[0]), at, n)
print("speech page: %s" % ("ok" if not failed else "%d failed" % failed), flush=True)
sys.exit(1 if failed else 0)
