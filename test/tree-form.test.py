"""The tree page reading one tree form through the figaro endpoint, in real
browsers: the mock form paints, a second client's edit repaints in place, and
an endpoint that never answers leaves the page's own copy with a plain line."""
import http.server
import json
import sys
import threading

from playwright.sync_api import TimeoutError as PlaywrightTimeout, sync_playwright

ROOT, FIXTURE = sys.argv[1], json.load(open(sys.argv[2]))


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_address[1]}/"
failures = []


def settles(pg, **line):
    """A slow machine reads the form late: wait for the line, and let the check say what stood there instead."""
    try:
        pg.locator(".tree-form-line").filter(**line).wait_for(timeout=10000)
    except PlaywrightTimeout:
        pass


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


SEEN = """() => ({
  line: document.querySelector('.tree-form-line')?.textContent ?? '',
  h1: document.querySelector('.tree-head h1')?.textContent ?? '',
  cards: document.querySelectorAll('.cards .card').length,
  cardNames: [...document.querySelectorAll('.cards .card h2')].map((h) => h.textContent.trim()),
  readonly: document.documentElement.hasAttribute('data-tree-readonly'),
  failed: document.documentElement.classList.contains('tree-failed'),
})"""

with sync_playwright() as p:
    for setup in FIXTURE["setups"]:
        browser = getattr(p, setup["engine"]).launch()
        for row in FIXTURE["rows"]:
            name = f"{setup['name']}: {row['name']}"
            pg = browser.new_page(viewport=setup["viewport"], has_touch=setup["touch"], is_mobile=setup["touch"])
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(URL + row["query"])
            pg.wait_for_selector(".tree-form-line", timeout=10000)
            settles(pg, has_not_text="Reading")
            for s in row["steps"]:
                if "click" in s:
                    pg.click(s["click"])
                pg.wait_for_timeout(s.get("wait", 800))
            if "line" in row["expect"]:
                settles(pg, has_text=row["expect"]["line"])
            got = pg.evaluate(SEEN)
            for k, v in row["expect"].items():
                if k == "line":
                    check(v in got[k], f"{name}: line says '{v}' ({got[k]!r})")
                elif k == "cardNames":
                    check(all(n in got[k] for n in v), f"{name}: cards include {v}")
                else:
                    check(got[k] == v, f"{name}: {k} is {v!r} ({got[k]!r})")
            check(not errors, f"{name}: no page errors {errors}")
            pg.close()
        browser.close()

server.shutdown()
if failures:
    print(f"tree form: FAILED ({len(failures)} failures)")
    sys.exit(1)
print("tree form: ok")
