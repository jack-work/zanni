"""Hands-free capture modes in the browser: zero-PCM against releasing the
microphone while a reply plays, measured against the mock /stt/handsfree.
Rows, setups and modes: test/fixtures/handsfree-capture.json.
OUT=<file> writes every measured run as JSON."""
import json
import os
import resource
import shutil
import statistics
import subprocess
import sys
import time
import urllib.parse
import urllib.request

resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import MAIN, Door, LeakError, close_declaring, draft, hands_usable, prove_leak_check, reusing, settle, until

here = os.path.dirname(os.path.abspath(__file__))
bundle = os.path.abspath(sys.argv[1])
fixture = json.load(open(sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, "fixtures", "handsfree-capture.json")))
only = os.environ.get("ROWS")
only_setup = os.environ.get("SETUPS")
only_mode = os.environ.get("MODES")
reps_cap = int(os.environ.get("REPS", "0"))
RIG = open(os.path.join(here, "handsfree-capture-rig.js")).read()
OUT = os.environ.get("OUT")
CRASHES = os.environ.get("CRASHES")
STEP_MS = 30000

PAGE = """() => {
  const fw = document.querySelector('.fw');
  return {
    handsState: fw ? fw.dataset.hands || '' : '',
    end: fw ? fw.dataset.handsEnd || '' : '',
    liveTracks: window.__tracks.filter((t) => t.readyState === 'live').length,
    tracksMade: window.__tracks.length,
    labels: window.__tracks.filter((t) => t.readyState === 'live').map((t) => t.fakeLabel || t.label),
    asks: window.__asks,
    types: window.__types.map((t) => t[0]),
    typeNow: navigator.audioSession.type,
    openSockets: window.__hfs.filter((w) => w.readyState < 2).length,
    hfSockets: window.__hfs.length,
    played: window.__played.slice(),
    contexts: window.__ac.map((c) => c.state + '@' + Math.round(c.currentTime * 1000)),
    note: (document.querySelector('.fw-status-line[data-kind=note]') || {}).textContent || null,
    tiles: window.__tiles || null,
    capture: fw ? fw.dataset.handsCapture || '' : '',
    hands: !!document.querySelector('.fw-hands-free'),
    realMedia: window.__realMedia,
    mediaElements: document.querySelectorAll('audio, video').length,
  };
}"""

failures = []


def fake_running(pg):
    return pg.evaluate("window.__fakeAudio ? window.__fakeAudio().running : -1")


def descendants(root):
    kids = {}
    for d in os.listdir("/proc"):
        if not d.isdigit():
            continue
        try:
            ppid = int(open("/proc/%s/stat" % d).read().rsplit(")", 1)[1].split()[1])
        except (OSError, IndexError, ValueError):
            continue
        kids.setdefault(ppid, []).append(int(d))
    out, todo = [], [root]
    while todo:
        for k in kids.get(todo.pop(), []):
            out.append(k)
            todo.append(k)
    return out


class Crashes:
    def __init__(self):
        self.since = time.time()
        self.cgroup = open("/proc/self/cgroup").read().strip().split(":")[-1]
        self.rows = []
        self.events = []
        self.seen = set()
        self.launches = {}
        self.journal = shutil.which("journalctl")
        if not self.journal:
            print("     no journal here: crashes are not counted by this run", flush=True)

    def poll(self, launch):
        if not self.journal:
            return
        out = subprocess.run([self.journal, "--since", "@%d" % int(self.since), "-t", "systemd-coredump", "-o", "json", "--no-pager"], capture_output=True, text=True).stdout
        for line in out.splitlines():
            try:
                e = json.loads(line)
            except ValueError:
                continue
            pid = e.get("COREDUMP_PID")
            if not pid or e.get("COREDUMP_CGROUP") != self.cgroup or pid in self.seen:
                continue
            self.seen.add(pid)
            at = int(e.get("COREDUMP_TIMESTAMP") or e.get("__REALTIME_TIMESTAMP")) / 1e6
            row = next((r for r in self.rows if r["start"] <= at < r["closing"]), None)
            closing = next((r for r in self.rows if r["closing"] <= at <= r["closed"] + 2), None)
            ev = {
                "pid": int(pid), "comm": e.get("COREDUMP_COMM"), "signal": e.get("COREDUMP_SIGNAL_NAME") or e.get("COREDUMP_SIGNAL"),
                "at": time.strftime("%H:%M:%S", time.localtime(at)), "launch": launch, "saved": bool(e.get("COREDUMP_FILENAME")),
                "phase": "during row" if row else "context close" if closing else "browser teardown",
                "row": (row or closing or {}).get("name", ""),
            }
            ev["epoch"] = at
            self.events.append(ev)
            self.launches[launch] = self.launches.get(launch, 0) + 1
            print("     crash: %s" % json.dumps(ev), flush=True)
            if ev["saved"]:
                self.stop("saved core from %s %d" % (ev["comm"], ev["pid"]))
            if ev["phase"] == "during row":
                self.stop("crash during row %s" % ev["row"])
            burst = [x for x in self.events if at - 60 <= x["epoch"] <= at]
            if len(burst) >= 3:
                self.stop("%d crashes within 60 s" % len(burst))
        rows = sum(1 for r in self.rows if r["name"].startswith("webkit/"))
        teardown = sum(1 for x in self.events if x["launch"] == "webkit" and x["phase"] != "during row")
        if rows >= 6 and teardown * 3 > rows:
            self.stop("%d WebKit teardown crashes in %d WebKit rows (over 1 per 3)" % (teardown, rows))

    def stop(self, why):
        print("STOP: %s" % why, flush=True)
        self.write()
        os._exit(5)

    def write(self):
        if CRASHES:
            per_row = {}
            for x in self.events:
                per_row[x["row"] or "(between rows)"] = per_row.get(x["row"] or "(between rows)", 0) + 1
            json.dump({"cgroup": self.cgroup, "events": self.events, "rows": len(self.rows), "webkit_rows": sum(1 for r in self.rows if r["name"].startswith("webkit/")), "crashes_per_row": per_row}, open(CRASHES, "w"), indent=1)


def cores_off(engine):
    seen = 0
    for pid in descendants(os.getpid()):
        try:
            limits = open("/proc/%d/limits" % pid).read()
        except OSError:
            continue
        line = next((l for l in limits.splitlines() if l.startswith("Max core file size")), "")
        soft, hard = line.split()[4:6] if line else ("?", "?")
        if soft != "0" or hard != "0":
            sys.exit("hands-free capture: %s worker %d may write cores (soft %s, hard %s); stopping" % (engine, pid, soft, hard))
        seen += 1
    print("     %s: core size 0 soft and hard on %d worker processes" % (engine, seen), flush=True)


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what, flush=True)
    if not ok:
        failures.append(what)


def post(door, path, body):
    urllib.request.urlopen(urllib.request.Request(door.base + path, data=json.dumps(body).encode(), method="POST")).read()


def screen(pg, door):
    got = pg.evaluate(PAGE)
    st = door.state()
    runs = st["handsfree"]
    last = runs[-1] if runs else {}
    got["client"] = last.get("client", [])
    got["replies"] = last.get("replies", [])
    got["leaked"] = sum(r.get("leaked", 0) for r in runs)
    got["mutedFrames"] = sum(r.get("mutedFrames", 0) for r in runs)
    got["gatewayEnded"] = last.get("ended", "")
    got["bracket"] = [x for x in got["client"] if x in ("mute", "unmute")]
    got["replyStreams"] = [r.get("replyStream", "") for r in runs]
    got["retired"] = sum(r.get("retired", 0) for r in runs)
    got["sayTurns"] = [t for r in st.get("says", []) for t in r["say"]]
    got["quaHandsFree"] = any("hands_free" in json.dumps(p) for p in st.get("quaParams", []))
    got["quas"] = len(st.get("quaParams", []))
    return got


def open_drawer(pg):
    pg.locator(".zr-pit-knob").focus()
    pg.keyboard.press("Enter")
    pg.wait_for_selector(".zr-pit[data-snap='half']")


def open_pit(pg):
    hands_usable(pg)
    open_drawer(pg)
    row = pg.locator(".fw-hands")
    row.scroll_into_view_if_needed()
    pg.wait_for_timeout(400)
    return row


def step(pg, door, s, marks, pages):
    d = s["do"]
    if d == "on":
        open_pit(pg).click()
        pg.keyboard.press("Escape")
        pg.wait_for_selector(".fw-hands-free", timeout=STEP_MS)
        return True
    if d == "try":
        open_drawer(pg)
        pg.wait_for_timeout(1200)
        pg.evaluate("window.__tiles = [...document.querySelectorAll('.fw-controls .zr-pit-row')].map((r) => r.dataset.action)")
        row = pg.locator(".fw-hands")
        if row.count():
            row.click(force=True, timeout=2000)
        pg.keyboard.press("Escape")
        pg.wait_for_timeout(800)
        return True
    if d == "until":
        for _ in range(STEP_MS // 50):
            if screen(pg, door).get(s["key"]) == s["is"]:
                return True
            pg.wait_for_timeout(50)
        return False
    if d == "replies":
        for _ in range(STEP_MS // 50):
            got = screen(pg, door)["replies"]
            if len(got) >= s["n"] and all(r[s.get("has", "mic")] for r in got[: s["n"]]):
                return True
            pg.wait_for_timeout(50)
        return False
    if d == "tap":
        marks["tap"] = pg.evaluate("Date.now()")
        pg.click('.zr-composer [aria-label="%s"]' % s["label"])
        return True
    if d == "wait":
        pg.wait_for_timeout(s["ms"])
        return True
    if d == "event":
        if s["what"] == "pagehide":
            pg.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }))")
        else:
            pg.evaluate("Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange'))")
        return True
    if d == "end-tracks":
        pg.evaluate("window.__endTracks()")
        return True
    if d == "drop":
        pg.evaluate("window.__hfs.forEach((w) => w.close())")
        return True
    if d == "typed":
        other = pages["other"]()
        draft(other, s["text"])
        other.keyboard.press("Enter")
        other.wait_for_timeout(300)
        return True
    raise ValueError(d)


def measure(got, marks):
    m = {"capture": got["capture"]}
    r = got["replies"][0] if got["replies"] else None
    played = got["played"]
    if r and r.get("mic"):
        ends = [t for t in played if t <= r["mic"]]
        if ends:
            m["gapMs"] = r["mic"] - max(ends)
            if r.get("quiet"):
                m["quietMs"] = r["quiet"] - max(ends)
    if "tap" in marks and r:
        after = [t for t in played if t >= marks["tap"] - 5]
        if after:
            m["tapSilentMs"] = min(after) - marks["tap"]
        if r.get("mic"):
            m["tapMicMs"] = r["mic"] - marks["tap"]
    return m


def summary(xs):
    if not xs:
        return None
    xs = sorted(xs)
    return {"n": len(xs), "min": xs[0], "median": statistics.median(xs), "p90": xs[min(len(xs) - 1, int(0.9 * len(xs)))], "max": xs[-1]}


results = []
checked = {}
crashes = Crashes()
with sync_playwright() as p:
    for setup in fixture["setups"]:
        if only_setup and setup["name"] not in only_setup.split(","):
            continue
        engine = getattr(p, setup["engine"])
        launch = setup["name"]
        browser = reusing(engine.launch(args=["--autoplay-policy=no-user-gesture-required"] if setup["engine"] == "chromium" else []))
        pages = getattr(browser, "_pages", None)
        if pages is not None:
            proof = Door(bundle, 15)
            try:
                def idle_fig():
                    ctx = browser.new_context(viewport={"width": 390, "height": 844})
                    ctx.add_init_script(RIG)
                    pg = ctx.new_page()
                    pg.goto(proof.url + "?rig=" + urllib.parse.quote(json.dumps({"audio": setup["audio"]})) + "#/gluck/" + MAIN)
                    until(pg, "document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'", STEP_MS)
                    return pg
                for line in prove_leak_check(pages, idle_fig, lambda line: print("     %s %s" % (launch, line), flush=True)):
                    check(True, "%s: leak check proven red first: %s" % (launch, line))
                if setup["audio"] == "fake":
                    pg = idle_fig()
                    pg.evaluate("() => { new AudioContext(); }")
                    left = fake_running(pg)
                    check(left == 1, "%s: the fake audio check proven red first: a context left running is seen (%s)" % (launch, left))
                    if left != 1:
                        sys.exit(1)
                    pg.evaluate("() => window.__ac.forEach((c) => c.close())")
                    close_declaring(pg, audio=0)
            except AssertionError as e:
                check(False, "%s: the leak check did not prove red: %s" % (launch, e))
                sys.exit(1)
            finally:
                proof.stop()
        for row in fixture["rows"]:
            if only and not any(o in row["name"] for o in only.split("|")):
                continue
            for mode in row.get("modes", fixture["modes"]):
                if only_mode and mode not in only_mode.split(","):
                    continue
                plan = fixture["plans"][mode]
                metrics = []
                reps = min(row.get("reps", 1), reps_cap) if reps_cap else row.get("reps", 1)
                for rep in range(reps):
                    name = "%s/%s: %s" % (setup["name"], mode, row["name"]) + (" #%d" % (rep + 1) if row.get("reps", 1) > 1 else "")
                    door = Door(bundle, 15)
                    ctxs = []
                    span = {"name": name, "start": time.time(), "closing": float("inf"), "closed": float("inf")}
                    crashes.rows.append(span)
                    try:
                        script = dict(fixture["script"])
                        script.update(row.get("script", {}))
                        script.update(row.get("script_by_mode", {}).get(mode, {}))
                        post(door, "/__handsfree", script)
                        rig = {"audio": setup["audio"], "mic": row.get("mic", [{}])}

                        def page(viewport=None):
                            ctx = browser.new_context(viewport=viewport or {"width": 390, "height": 844})
                            ctxs.append(ctx)
                            ctx.add_init_script(RIG)
                            pg = ctx.new_page()
                            pg.goto(door.url + "?hf-capture=%s&hf-gap=%s&rig=%s#/gluck/%s" % (plan["capture"], plan["gap"], urllib.parse.quote(json.dumps(rig)), MAIN))
                            until(pg, "document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'", STEP_MS)
                            pg.wait_for_selector(".zr-composer .zr-input")
                            pg.wait_for_timeout(500)
                            return pg

                        errors = []
                        pg = page()
                        if not checked.get(setup["name"]):
                            cores_off(setup["name"])
                            checked[setup["name"]] = True
                        pg.on("crash", lambda: errors.append("page crashed mid-run"))
                        pg.on("pageerror", lambda e: errors.append(str(e)))
                        marks = {}
                        done = True
                        for i, s in enumerate(row["steps"]):
                            try:
                                done = step(pg, door, s, marks, {"other": lambda: page({"width": 1280, "height": 800})})
                            except Exception as e:
                                done = False
                                print("     %s: %s" % (type(e).__name__, str(e).splitlines()[0]))
                            if not done:
                                check(False, "%s: step %d %s" % (name, i + 1, json.dumps(s)))
                                got = screen(pg, door)
                                print("     screen:", json.dumps({k: v for k, v in got.items() if k != "played"})[:900])
                                break
                        if done:
                            got = screen(pg, door)
                            want = dict(row.get("expect", {}))
                            want.update(row.get("expect_by_mode", {}).get(mode, {}))
                            picked = {k: got.get(k) for k in want}
                            check(picked == want, "%s: %s" % (name, json.dumps(picked) if picked != want else "as expected"))
                            m = measure(got, marks)
                            m.update({"setup": setup["name"], "mode": mode, "row": row["name"], "rep": rep})
                            metrics.append(m)
                            results.append(m)
                        if setup["audio"] == "fake":
                            try:
                                media = pg.evaluate("[window.__realMedia, document.querySelectorAll('audio, video').length]")
                            except Exception as e:
                                media = str(e).splitlines()[0]
                            check(media == [0, 0], "%s: no real media under the fake engine (plays, elements) %s" % (name, media))
                        check(not errors, "%s: no page errors %s" % (name, errors))
                    finally:
                        if pages is not None:
                            for c in ctxs:
                                for open_pg in c.pages:
                                    try:
                                        stop = open_pg.locator('.zr-composer [aria-label="Stop hands-free"]')
                                        if stop.count():
                                            stop.click()
                                            open_pg.wait_for_selector('.zr-composer [aria-label="Stop hands-free"]', state="detached", timeout=5000)
                                        settle(open_pg, cap_ms=2500)
                                        if setup["audio"] == "fake":
                                            running = fake_running(open_pg)
                                            check(running == 0, "%s: no fake AudioContext running at the row's end (%s running)" % (name, running))
                                    except Exception as e:
                                        check(False, "%s: could not end the row cleanly: %s" % (name, str(e).splitlines()[0]))
                        span["closing"] = time.time()
                        for c in ctxs:
                            try:
                                close_declaring(c, audio=0)
                            except LeakError as e:
                                check(False, "%s: strict leak check: %s" % (name, str(e).splitlines()[0]))
                            except AssertionError as e:
                                check(False, "%s: retire: %s" % (name, str(e).splitlines()[0]))
                        span["closed"] = time.time()
                        print("     retired %s %s" % (setup["engine"], time.strftime("%H:%M:%S")), flush=True)
                        door.stop()
                    crashes.poll(launch)
                fell = [m for m in metrics if m["capture"] and m["capture"] != mode]
                if fell:
                    print("     %s/%s %s: %d run(s) fell back to %s and are not counted" % (setup["name"], mode, row["name"][:48], len(fell), fell[0]["capture"]))
                for key in ("gapMs", "quietMs", "tapSilentMs", "tapMicMs"):
                    s = summary([m[key] for m in metrics if key in m and m["capture"] == mode])
                    if s:
                        print("     %s/%s %s %s: %s" % (setup["name"], mode, row["name"][:48], key, json.dumps(s)))
        browser.close()
        time.sleep(3)
        crashes.poll(launch)
        print("     %s: %d crash event(s) this launch, %d rows" % (launch, crashes.launches.get(launch, 0), sum(1 for r in crashes.rows if r["name"].startswith(launch + "/"))), flush=True)

crashes.write()
if OUT:
    json.dump(results, open(OUT, "w"), indent=1)
if failures:
    print("hands-free capture: FAILED (%d failures)" % len(failures))
    sys.exit(1)
print("hands-free capture: ok")
