"""filo's native captions against a declarative fixture: which track shows, the
conflict rule, the one sidecar fallback and its replacement. Served over http,
since filo only takes same-origin http subtitle sources."""
import functools
import http.server
import json
import os
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(sys.argv[1])
FIXTURE = json.load(open(sys.argv[2]))
VTT = "/test/fixtures/filo-captions/en.vtt"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_address[1]}/{FIXTURE['page']}"

ADD = """([label, language]) => {
  const t = document.createElement('track');
  t.kind = 'subtitles'; t.label = label; t.srclang = language;
  document.getElementById('media').appendChild(t);
}"""
STATE = """() => {
  const media = document.getElementById('media'), p = window.player;
  const ours = [...media.querySelectorAll('track')].filter(t => !t.dataset.native).map(t => t.track);
  const modes = {};
  [...media.textTracks].forEach(t => { if (!ours.includes(t)) modes[t.label] = t.mode; });
  const sidecar = [...media.querySelectorAll('track')].filter(t => !t.dataset.native);
  return { modes, transport: p.subtitleTransport, state: p.subtitleState, sidecars: ours.length,
           sidecarLangs: sidecar.map(t => t.srclang), sidecarModes: sidecar.map(t => t.track.mode),
           error: (window.events || []).filter(e => e[0] === 'filo:subtitleerror').map(e => e[1].reason).pop() || null };
}"""

failures = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(args=["--no-sandbox"])
    for row in FIXTURE["rows"]:
        pg = browser.new_page(viewport={"width": 1000, "height": 700})
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(URL)
        pg.wait_for_function("window.player && document.getElementById('media').readyState >= 1")
        pg.evaluate("""() => { window.events = window.events || [];
          ['filo:subtitleerror'].forEach(n => document.addEventListener(n, e => window.events.push([n, e.detail]), true)); }""")
        for t in row["native"]:
            pg.evaluate(ADD.replace("document.createElement('track');", "document.createElement('track'); t.dataset.native = '1';"),
                        [t["label"], t["language"]])
        offers = [{"id": o["id"], "language": o["language"], "label": o["label"], "src": VTT,
                   "hls": {"name": o["hls"]}} for o in row["offers"]]
        pg.evaluate("o => { player.setSubtitleMode('native'); player.setItem({ itemId: 'feedface01', subtitles: o, subtitleMode: 'native' }); }", offers)
        pg.evaluate("id => player.setSubtitle(id)", row["pick"])
        for s in row["steps"]:
            if "wait" in s:
                pg.wait_for_timeout(s["wait"])
            elif "show" in s:
                pg.evaluate("l => { const t = [...document.getElementById('media').textTracks].find(t => t.label === l); t.mode = 'showing'; }", s["show"])
            elif "remove" in s:
                pg.evaluate("l => [...document.querySelectorAll('#media track')].find(t => t.dataset.native && t.label === l).remove()", s["remove"])
            elif "off" in s:
                pg.evaluate("() => player.setSubtitle(null)")
            elif "pick" in s:
                pg.evaluate("id => player.setSubtitle(id)", s["pick"])
            elif "item" in s:
                pg.evaluate("([id, o]) => player.setItem({ itemId: id, subtitles: o, subtitleMode: 'native' })", [s["item"], offers])
            elif "mode" in s:
                pg.evaluate("m => player.setSubtitleMode(m)", s["mode"])
            elif "detach" in s:
                pg.evaluate("() => player.detach()")
            elif "add" in s:
                pg.evaluate(ADD.replace("document.createElement('track');", "document.createElement('track'); t.dataset.native = '1';"),
                            [s["add"]["label"], s["add"]["language"]])
        got = pg.evaluate(STATE)
        want = row["expect"]
        bad = []
        for label, mode in want.get("modes", {}).items():
            if got["modes"].get(label) != mode:
                bad.append(f"{label} is {got['modes'].get(label)}, want {mode}")
        for key in ("transport", "sidecars", "state", "error", "sidecarLangs", "sidecarModes"):
            if key in want and got[key] != want[key]:
                bad.append(f"{key} is {got[key]!r}, want {want[key]!r}")
        if errors:
            bad.append(f"page errors {errors}")
        print(("ok   " if not bad else "FAIL ") + row["name"] + ("" if not bad else ": " + "; ".join(bad)))
        if bad:
            failures.append(row["name"])
        pg.close()
    browser.close()
server.shutdown()
if failures:
    print(f"filo captions: FAILED ({len(failures)} failures)")
    sys.exit(1)
print("filo captions: ok")
