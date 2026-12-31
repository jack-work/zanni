"""The speech page (?speech) in Chromium and WebKit at phone size, against the wire of its plan.
Setups, words and texts: test/fixtures/speech-page.json. SHOTS=<dir> keeps pictures of both sides, light and dark.
SITE_CERT and SITE_KEY: the bundle is the page's own build, served at the root with no policy but its own meta tag."""
import atexit
import base64
import functools
import hashlib
import http.server
import io
import json
import os
import re
import resource
import signal
import ssl
import struct
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.request
import wave
from urllib.parse import parse_qs, urlsplit

resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import Endpoint, reusing, synthetic_mic, until

here = os.path.dirname(os.path.abspath(__file__))
bundle = os.path.abspath(sys.argv[1])
rows_file = sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, "fixtures", "speech-page.json")
fixture = json.load(open(rows_file))
SHOTS = os.environ.get("SHOTS")
SITE = "SITE_CERT" in os.environ
BASE = "/" if SITE else "/chat/"
SAID = fixture["said"]
HINT = "The words appear here while you talk."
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


class Site(http.server.SimpleHTTPRequestHandler):
    """The page's own build at the root, and a socket that opens; it counts the sockets that reach it."""
    lines = 0

    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path == "/lines":
            count = str(Site.lines).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(count)))
            self.end_headers()
            self.wfile.write(count)
            return None
        key = self.headers.get("Sec-WebSocket-Key")
        if not key:
            return super().do_GET()
        Site.lines += 1
        self.send_response(101)
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", base64.b64encode(hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode())
        self.end_headers()
        self.close_connection = True
        self.rfile.read(2)

    protocol_version = "HTTP/1.1"


def serve_site(tls):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Site, directory=bundle))
    server.daemon_threads = True
    if tls:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(os.environ["SITE_CERT"], os.environ["SITE_KEY"])
        server.socket = context.wrap_socket(server.socket, server_side=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return "http%s://127.0.0.1:%d/" % ("s" if tls else "", server.server_port)


class Wire:
    """The service of the plan: sockets are kept in order, and a row makes each one speak."""

    def __init__(self, page, connected):
        self.page = page
        self.words = []
        self.voices = []
        self.posts = []
        self.clips = []
        self.gone = set()
        answer = lambda body: lambda r: r.fulfill(json=body) if connected else r.fulfill(status=404, body="404 page not found")
        page.route(re.compile(r"/audio/speech/limits"), answer(fixture["limits"]))
        page.route(re.compile(r"/audio/speech/voices"), answer(fixture["voices"]))
        page.route(re.compile(r"/audio/speech/clip/"), self.clip)
        page.route(re.compile(r"/stt/speech/file"), self.post)
        page.route_web_socket(re.compile(r"^wss?://[^/]+%s(stt|audio)/.*(stream|tts)\?" % BASE), self.socket)

    def clip(self, route):
        self.clips.append(urlsplit(route.request.url).path.rsplit("/", 1)[1])
        if self.clips[-1] in self.gone:
            route.fulfill(status=404, body="no such clip")
        else:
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
    page.emulate_media(color_scheme="light")


def fits(page):
    s = page.evaluate(STATE)
    assert s["wide"] <= page.viewport_size["width"] and not s["small"] and not s["outside"], ("layout", s["wide"], s["small"], s["outside"])


def listen_live(page, wire, setup):
    line = recording(page, wire)
    assert line["url"].path == BASE + "stt/speech/stream" and "aria" not in line["query"], line["url"]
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


def listen_quiet(page, wire, setup):
    page.evaluate("""() => { const real = window.setTimeout; window.setTimeout = (fn, ms, ...rest) => { if (ms === 180000) window.__quiet = fn; return real(fn, ms, ...rest); }; }""")
    line = recording(page, wire)
    wire.tell(line, type="final", text=SAID["firm"], offset_ms=0)
    eventually(page, "firm words", lambda: SAID["firm"] in page.evaluate(STATE)["words"])
    page.evaluate("window.__quiet()")
    eventually(page, "the end is said", lambda: line["said"] == ["end"])
    closed(page, wire)
    wire.tell(line, type="done", text=SAID["firm"])
    eventually(page, "why it stopped", lambda: page.evaluate(STATE)["note"] == "Stopped after 3 minutes without a new word. The words are kept.")
    assert page.evaluate(STATE)["words"] == SAID["firm"]
    fits(page)
    if SHOTS:
        page.screenshot(path=os.path.join(SHOTS, "%s-quiet.png" % setup["engine"]))
    tap(page, "Go on")
    eventually(page, "a second line", lambda: len(wire.words) == 2)
    wire.tell(wire.words[1], type="ready")
    eventually(page, "it listens again", lambda: page.evaluate(STATE)["live"] == 1 and page.evaluate(STATE)["note"] == "Listening.")
    tap(page, "Stop")
    wire.tell(wire.words[1], type="done", text=SAID["pale"])
    eventually(page, "both words", lambda: page.evaluate(STATE)["words"] == SAID["firm"] + "\n\n" + SAID["pale"])
    closed(page, wire)


def listen_lost(page, wire, setup):
    line = recording(page, wire)
    wire.tell(line, type="partial", text=SAID["pale"], offset_ms=0)
    eventually(page, "pale words", lambda: page.evaluate(STATE)["pale"])
    line["ws"].close(code=1011)
    eventually(page, "the loss is told", lambda: "connection was lost" in page.evaluate(STATE)["note"])
    assert page.evaluate(STATE)["words"] == SAID["pale"]
    closed(page, wire)


def listen_bare_tongue(page, wire, setup):
    """Browsers set to plain English say "en"; the recognizer takes a tongue only with its region and refuses the line at once."""
    asked = page.evaluate("[navigator.language, ...navigator.languages]")
    assert set(asked) == {"en"}, asked
    line = recording(page, wire)
    assert line["query"]["lang"] == ["en-US"], line["query"]
    tap(page, "Stop")
    wire.tell(line, type="done", text=SAID["last"])
    eventually(page, "the words", lambda: page.evaluate(STATE)["words"] == SAID["last"])
    tap(page, "Record")
    eventually(page, "a second line", lambda: len(wire.words) == 2)
    wire.tell(wire.words[1], type="error", code="speech", text="azure stt: dial: 400 Bad Request")
    eventually(page, "the refusal is told", lambda: page.evaluate(STATE)["note"].startswith("The recognizer refused to start"))
    seen = page.evaluate("(() => { const n = document.querySelector('.sp-note[data-failed]'); const b = n.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && getComputedStyle(n).color !== getComputedStyle(document.querySelector('.sp-hint, .sp-time')).color; })()")
    assert seen, "the refusal stands in sight and stands out"
    if SHOTS:
        page.screenshot(path=os.path.join(SHOTS, "%s-refused.png" % setup["engine"]))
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


def speak_voice(page, wire, setup):
    tap(page, "Speak")
    eventually(page, "the voices", lambda: page.locator(".sp-pick select option").count() > 3)
    page.locator(".sp-text").fill(TEXT)
    tap(page, "Play")
    eventually(page, "the first part asked", lambda: len(wire.voices) == 1 and wire.voices[0]["said"] == ["text", "end"])
    wire.make(wire.voices[0], None)
    eventually(page, "live sound", lambda: page.evaluate(STATE)["note"] == "")
    page.locator(".sp-pick:not(.sp-pick-speed) select").select_option("en-GB-RyanNeural")
    eventually(page, "the part asked of the other voice", lambda: len(wire.voices) == 2 and wire.voices[1]["said"] == ["text", "end"])
    assert wire.voices[1]["query"]["voice"] == ["en-GB-RyanNeural"], wire.voices[1]["query"]
    page.wait_for_timeout(500)
    wire.make(wire.voices[1], None)
    page.wait_for_timeout(500)
    assert page.evaluate(STATE)["note"] == "" and page.get_by_role("button", name="Stop", exact=True).is_visible(), ("the other voice is heard without a tap", page.evaluate(STATE)["note"])
    tap(page, "Stop")


def speak_gone(page, wire, setup):
    tap(page, "Speak")
    eventually(page, "the voices", lambda: page.locator(".sp-pick select option").count() > 3)
    page.locator(".sp-text").fill(TEXT)
    wire.gone.add("202612-b")
    tap(page, "Play")
    eventually(page, "the first part asked", lambda: len(wire.voices) == 1 and wire.voices[0]["said"] == ["text", "end"])
    wire.make(wire.voices[0], "202612-a")
    eventually(page, "the second part asked", lambda: len(wire.voices) == 2 and wire.voices[1]["said"] == ["text", "end"])
    wire.stored(wire.voices[1], "202612-b")
    eventually(page, "the gone sound tried, its part and the third one asked", lambda: wire.clips == ["202612-b"] and len(wire.voices) == 4 and all(v["said"] == ["text", "end"] for v in wire.voices))
    again = next(v for v in wire.voices[2:] if v["text"] == wire.voices[1]["text"])
    wire.make(again, None)
    eventually(page, "it reads on without a tap", lambda: page.evaluate(STATE)["part"] == 1 and page.evaluate(STATE)["note"] == "")
    tap(page, "Stop")


def own_host(page, wire, setup):
    """Playwright's socket mock takes a line before the browser asks its policy, so the other rows say nothing about connect-src: these two lines are real."""
    dial = """(url) => new Promise((done) => {
      const line = new WebSocket(url);
      line.onopen = () => { line.close(); done('open'); };
      line.onerror = () => done('error');
      setTimeout(() => done('silent'), 5000);
    })"""
    lines = lambda: int(urllib.request.urlopen(URL + "lines").read())
    host = urlsplit(page.url).netloc
    assert page.url.startswith("https://"), page.url
    before = lines()
    got = page.evaluate(dial, "wss://%s/line" % host)
    page.wait_for_timeout(300)
    refused = page.evaluate("window.__csp")
    assert got == "open" and refused == [] and lines() == before + 1, ("a line to the page's own host", got, refused, lines() - before)
    foreign = page.evaluate(dial, "wss://localhost:%s/line" % host.split(":")[1])
    eventually(page, "the policy refuses a line to another host", lambda: page.evaluate("window.__csp"))
    refused = page.evaluate("window.__csp.splice(0)")
    print("     %s: a line to another host answers the page with: %s" % (setup["engine"], foreign), flush=True)
    answers = ("error", "silent") if setup["engine"] == "webkit" else ("error",)
    assert foreign in answers and refused == ["connect-src"] and lines() == before + 1, ("a line to another host", foreign, refused, lines() - before)


def fig_untouched(page, wire, setup):
    assert page.locator(".sp").count() == 0 and page.locator(".fw").count() == 1
    assert "sp-html" not in page.evaluate("document.documentElement.className")
    assert not wire.words and not wire.voices


ROWS = [
    ("live words, copy, one tap", listen_live, True, "speech"),
    ("a browser that says en without a region, and a refusal in words", listen_bare_tongue, True, "speech"),
    ("both sides say it when nothing is connected", nothing_connected, False, "speech"),
    ("a hidden page", listen_hidden, True, "speech"),
    ("three minutes without a word, and on again", listen_quiet, True, "speech"),
    ("a lost connection", listen_lost, True, "speech"),
    ("an M4A goes whole", listen_m4a, True, "speech"),
    ("three parts, a jump, a speed, stop", speak, True, "speech="),
    ("another voice while it reads", speak_voice, True, "speech"),
    ("a stored sound that is gone", speak_gone, True, "speech"),
    ("fig without the word", fig_untouched, True, "x=1"),
    ("a WAV is read here and streamed", listen_wav, True, "speech"),
    ("a recording only the browser can decode", listen_decoded, True, "speech"),
]
if SITE:
    ROWS = [(name, row, connected, "") for name, row, connected, _ in ROWS if row is not fig_untouched]
    ROWS.append(("a line to its own host and none to another", own_host, True, ""))
REAL_MEDIA = (listen_decoded, speak_gone)
OTHER_LINES = (fig_untouched, own_host)
ROW_SECONDS = 30


def clock():
    return time.strftime("%H:%M:%S", time.gmtime())


LINES = """() => {
  window.__lines = [];
  window.WebSocket = new Proxy(window.WebSocket, { construct: (Line, how) => { const line = new Line(...how); window.__lines.push(line); return line; } });
}"""


def lines_closed(page, wire):
    """The page's own view: playwright's on_close handler fails when the page closes a line without a reason."""
    states = page.evaluate("window.__lines.map((line) => line.readyState)")
    assert len(states) == len(wire.words) + len(wire.voices), ("lines seen in the page and by the mock", states, len(wire.words), len(wire.voices))
    return all(state >= 2 for state in states)


def nothing_left(page):
    """The first thing a row checks: the page it loaded carries nothing of the row before it."""
    s = page.evaluate(STATE)
    left = {"microphone tracks": s["made"], "sound": s["element"], "audio session": s["session"] != "auto", "words": s.get("words") not in (None, HINT)}
    assert not any(left.values()), ("left over from an earlier row", left)


def run_row(browser, setup, name, row, connected, query):
    """Whether the row is green."""
    print("row    %s %s %s" % (clock(), setup["engine"], name), flush=True)
    t0 = time.time()
    context = browser.new_context(viewport={"width": setup["width"], "height": setup["height"]}, has_touch=True, device_scale_factor=2, ignore_https_errors=SITE, locale="en" if row is listen_bare_tongue else "en-US")
    rig = synthetic_mic(context, setup["audio"])
    context.add_init_script("(%s)()" % PROBE)
    page = context.new_page()
    errors, crashed = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("crash", lambda _: crashed.append(True))
    wire = Wire(page, connected)
    try:
        page.goto((os.environ["SITE_TLS"] if row is own_host else URL) + "?" + query + "&" + rig)
        page.wait_for_selector(".fw" if row is fig_untouched else ".sp")
        nothing_left(page)
        page.evaluate(LINES)
        page.wait_for_timeout(200)
        row(page, wire, setup)
        if row not in OTHER_LINES:
            eventually(page, "every line closed", lambda: lines_closed(page, wire))
        assert page.evaluate(STATE)["live"] == 0, "the row leaves a live microphone track"
        csp = [x for x in page.evaluate("window.__csp") if not (SHOTS and row in (listen_live, listen_quiet, listen_bare_tongue, speak) and x.startswith("style-src"))]
        assert not errors and not csp and not crashed, (errors, csp, crashed)
        print("ok   %s: %s (%.1f s)" % (setup["engine"], name, time.time() - t0), flush=True)
        page.close()
        if page.is_closed():
            context.close()
            print("     closed %s %s" % (setup["engine"], clock()), flush=True)
        else:
            page.unroute_all()
        return True
    except Exception as e:
        print("FAIL %s: %s: %s" % (setup["engine"], name, str(e)[:900]), flush=True)
        traceback.print_exc(limit=-2)
        if SHOTS and not crashed and "crashed" not in str(e):
            try:
                page.screenshot(path=os.path.join(SHOTS, "FAIL-%s-%s.png" % (setup["engine"], re.sub(r"\W+", "-", name))), timeout=5000)
            except Exception as gone:
                print("     no picture: %s" % str(gone).splitlines()[0], flush=True)
        return False


def rows_from(browser, setup, first, tell):
    for n in range(first, len(ROWS)):
        tell("begin %d" % n)
        if ROWS[n][1] in REAL_MEDIA and setup["audio"] == "fake":
            print("skip %s: %s: NOT SEEN, real media ends headless WebKit" % (setup["engine"], ROWS[n][0]), flush=True)
            green = True
        else:
            green = run_row(browser, setup, *ROWS[n])
        tell("%s %d" % ("green" if green else "red", n))
        if not green:
            return


def run_from(at, first, progress):
    """Rows of one engine in one browser, WebKit's in one page by the kit's reuse, until a row is red: its page is not used again."""
    def tell(line):
        with open(progress, "a") as f:
            f.write(line + "\n")

    setup = fixture["setups"][at]
    p = sync_playwright().start()
    browser = reusing(getattr(p, setup["engine"]).launch())
    rows_from(browser, setup, first, tell)
    browser.close()
    p.stop()
    tell("closed")


def engine_rows(url, at):
    """A red, crashed or hanging row ends its process group; the next row gets a fresh browser. Returns the number of red rows."""
    engine, first, red = fixture["setups"][at]["engine"], 0, 0
    while first < len(ROWS):
        with tempfile.NamedTemporaryFile("r") as progress:
            child = subprocess.Popen([sys.executable, __file__, bundle, rows_file, url, str(at), str(first), progress.name], start_new_session=True)
            told, since, why = [], time.time(), None
            while child.poll() is None and not why:
                time.sleep(0.1)
                progress.seek(0)
                now = progress.read().splitlines()
                if now != told:
                    told, since = now, time.time()
                elif time.time() - since > ROW_SECONDS:
                    why = "over %d s" % ROW_SECONDS
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            child.wait()
            progress.seek(0)
            told = progress.read().splitlines()
        begun = [int(x.split()[1]) for x in told if x.startswith("begin ")]
        red += sum(x.startswith("red ") for x in told)
        last = begun[-1] if begun else first
        if not told or told[-1].startswith("begin "):
            print("FAIL %s: %s: %s" % (engine, ROWS[last][0], why or "its process ended with %s" % child.returncode), flush=True)
            red += 1
        elif told[-1] != "closed":
            print("FAIL %s: the browser's close after %s: %s" % (engine, ROWS[last][0], why or child.returncode), flush=True)
            red += 1
        first = last + 1
    return red


if len(sys.argv) > 3:
    URL = sys.argv[3]
    run_from(int(sys.argv[4]), int(sys.argv[5]), sys.argv[6])
    sys.exit(0)

if SHOTS:
    os.makedirs(SHOTS, exist_ok=True)
if SITE:
    url = serve_site(tls=False)
    os.environ["SITE_TLS"] = serve_site(tls=True)
else:
    endpoint = Endpoint(bundle, 12)
    atexit.register(endpoint.stop)
    url = endpoint.url
failed = sum(engine_rows(url, at) for at in range(len(fixture["setups"])))
print("speech page: %s" % ("ok" if not failed else "%d failed" % failed), flush=True)
sys.exit(1 if failed else 0)
