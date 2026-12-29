"""The tree menu in real browsers: a page built with --trees quillfeather, a
local tree list and invented trees, each row checked on a phone (Chromium and
WebKit, touch) and the desktop. The list and bodies are served here, so the
real fetch path runs: the hash is checked before anything is drawn."""
import hashlib
import http.server
import json
import sys
import threading
import time

from playwright.sync_api import sync_playwright

ROOT, FIXTURE = sys.argv[1], json.load(open(sys.argv[2]))
PAGE_FIXTURE = open(sys.argv[3], "rb").read()
STAMP = "2026-12-14T18:00:00Z"

HUGE = b"x" * (5 * 1024 * 1024 + 64 * 1024)


def project(doc):
    keep = lambda o, keys: {k: o[k] for k in keys if k in o}
    return {
        "version": 1,
        "people": [keep(p, ("id", "name", "given", "born", "died")) for p in doc["people"]],
        "unions": [keep(u, ("id", "partners", "children")) for u in doc["unions"]],
    }


files, entries, delays = {}, [], {}
for t in FIXTURE["trees"]:
    if t["body"] == "fixture":
        body = json.dumps(project(json.loads(PAGE_FIXTURE))).encode()
    elif t["body"] == "huge":
        body = HUGE
    else:
        body = json.dumps(t["body"]).encode()
    sha = hashlib.sha256(body).hexdigest()
    path = f"/trees/data/{t['id']}.{sha}.json"
    if not t.get("missing"):
        files[path] = body + (b" " if t.get("tamper") else b"")
    delays[path] = t.get("delay", 0)
    entries.append({"id": t["id"], "label": t["label"], "data": path, "sha256": sha, "version": 1, "updated": STAMP, "editable": t["editable"], "privacy": t["privacy"]})
INDEX = {"schema": 1, "default": FIXTURE["default"], "generated": STAMP, "trees": entries}
FOREIGN = json.loads(json.dumps(INDEX))
FOREIGN["trees"][1]["data"] = "https://example.invalid" + FOREIGN["trees"][1]["data"]
UNEDITABLE = json.loads(json.dumps(INDEX))
UNEDITABLE["trees"][0]["editable"] = False
mode = {"index": "ok"}
asked = []
cookies = []
GATE = "tree_gate=in"


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def log_message(self, *args):
        pass

    def do_GET(self):
        path = self.path.split("?")[0]
        if path.startswith("/trees/"):
            asked.append(path)
            carried = GATE in (self.headers.get("Cookie") or "")
            cookies.append(carried)
            if mode["index"] == "gated" and not carried:
                self.send_response(302)
                self.send_header("Location", "/login?rd=" + path)
                self.end_headers()
                return
            if path == "/trees/index.json":
                if mode["index"] == "slow":
                    time.sleep(1.2)
                if mode["index"] == "missing":
                    return self.send_error(404)
                if mode["index"] == "redirect":
                    self.send_response(302)
                    self.send_header("Location", "/trees/moved.json")
                    self.end_headers()
                    return
                lists = {"foreign": FOREIGN, "uneditable": UNEDITABLE}
                body = b"{" if mode["index"] == "garbled" else json.dumps(lists.get(mode["index"], INDEX)).encode()
            elif path in files:
                time.sleep(delays[path])
                body = files[path]
            else:
                return self.send_error(404)
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            if body is not HUGE:
                self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass
            return
        super().do_GET()


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_address[1]}/"
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


SEEN = """() => ({
  h1: document.querySelector('.tree-head h1')?.textContent ?? '',
  select: document.querySelector('.tree-switch-select')?.value ?? null,
  menu: !!document.querySelector('.tree-switch-label') && !document.querySelector('.tree-switch-label').hidden,
  search: location.search,
  notice: document.querySelector('.tree-notice')?.textContent ?? '',
  privacy: document.querySelector('.tree-privacy')?.textContent ?? '',
  failed: document.documentElement.classList.contains('tree-failed'),
  failure: document.querySelector('.tree-failure')?.textContent ?? '',
  noticeReason: document.querySelector('.tree-notice')?.dataset.reason ?? '',
  failureReason: document.querySelector('.tree-failure')?.dataset.reason ?? '',
  mapShown: !!document.querySelector('.tree-map')?.getClientRects().length,
  cards: document.querySelectorAll('.cards .card').length,
  readonly: document.documentElement.hasAttribute('data-tree-readonly'),
  editing: document.documentElement.classList.contains('tree-editing'),
  selectFocused: document.activeElement === document.querySelector('.tree-switch-select'),
  busy: document.querySelector('.tree-switch')?.getAttribute('aria-busy') === 'true',
  title: document.title,
  mapLabel: document.querySelector('.ordine-viewport')?.getAttribute('aria-label') ?? '',
  hash: location.hash,
  openCard: document.querySelector('.card:target')?.id ?? null,
})"""

with sync_playwright() as p:
    for setup in FIXTURE["setups"]:
        browser = getattr(p, setup["engine"]).launch()
        for row in FIXTURE["rows"]:
            if row.get("setups") and setup["name"] not in row["setups"]:
                continue
            name = f"{setup['name']}: {row['name']}"
            mode["index"] = row.get("index", "ok")
            asked.clear()
            cookies.clear()
            pg = browser.new_page(viewport=setup["viewport"], has_touch=setup["touch"], is_mobile=setup["touch"])
            if row.get("signedIn"):
                pg.context.add_cookies([{"name": "tree_gate", "value": "in", "url": URL}])
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            if row.get("session"):
                pg.add_init_script("for (const [k, v] of Object.entries(%s)) sessionStorage.setItem(k, v);" % json.dumps(row["session"]))
            held = []
            if row.get("holdIndexUntil"):
                pg.route("**/trees/index.json", lambda route: held.append(route))
            pg.goto(URL + row["query"], wait_until="commit")
            if row.get("holdIndexUntil"):
                pg.wait_for_function(
                    "p => (globalThis.treeMock?.asked ?? []).some(a => a.endsWith(p))",
                    arg=row["holdIndexUntil"], timeout=10000)
                for route in held:
                    route.continue_()
                pg.unroute("**/trees/index.json")
            pg.wait_for_selector(".tree-switch:not([hidden])", timeout=10000)
            pg.wait_for_timeout(600)
            for s in row.get("steps", []):
                if "pick" in s:
                    pg.select_option(".tree-switch-select", s["pick"])
                if "key" in s:
                    pg.focus(".tree-switch-select")
                    pg.keyboard.press(s["key"])
                if "click" in s:
                    pg.wait_for_selector(s["click"], timeout=5000)
                    pg.click(s["click"])
                if "hash" in s:
                    pg.evaluate("h => { location.hash = h; }", s["hash"])
                if s.get("back"):
                    pg.go_back(wait_until="commit")
                if s.get("forward"):
                    pg.go_forward(wait_until="commit")
                pg.wait_for_timeout(s.get("wait", 800))
            got = pg.evaluate(SEEN)
            want = row["expect"]
            for k, v in want.items():
                if k == "everyFetchSignedIn":
                    check(bool(cookies) and all(cookies) == v, f"{name}: every /trees/ fetch carried the session cookie is {v} ({cookies})")
                elif k == "notFetched":
                    hit = [a for a in asked for i in v if a.startswith(f"/trees/data/{i}.")]
                    check(hit == [], f"{name}: never fetched the data of {v} ({hit})")
                elif k == "fetchedData":
                    data = [a for a in asked if a.startswith("/trees/data/")]
                    check(data == v, f"{name}: data fetched {data}")
                elif isinstance(v, str) and k in ("notice", "failure", "noticeReason", "failureReason", "privacy", "mapLabel") and v:
                    check(v in got[k], f"{name}: {k} says '{v}' ({got[k]!r})")
                else:
                    check(got[k] == v, f"{name}: {k} is {v!r} ({got[k]!r})")
            for said, why in (("notice", "noticeReason"), ("failure", "failureReason")):
                if got[why]:
                    check(got[why] not in got[said], f"{name}: the {said} keeps its reason out of what a visitor reads ({got[said]!r})")
            noise = row.get("engineNoise")
            errors = [e for e in errors if not (noise and noise in e)]
            check(not errors, f"{name}: no page errors {errors}")
            pg.close()
        browser.close()

server.shutdown()
if failures:
    print(f"tree menu: FAILED ({len(failures)} failures)")
    sys.exit(1)
print("tree menu: ok")
