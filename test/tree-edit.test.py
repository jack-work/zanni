"""The tree page's edit mode in a real browser, against the mock edit endpoint on
the invented fixture. Every row of the fixture runs at every setup (phone with
touch, desktop): the steps, then what the screen must show. The page reaches
the endpoint only through its fetch, so the mock answers with the edit service's
wire contract (401 and 403 JSON, 409 with the head, 422 with reasons). No row
may leave a page error. Shots of each row's last screen go to the optional
third argument's directory."""
import functools
import http.server
import json
import os
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = sys.argv[1]
FIXTURE = json.load(open(sys.argv[2]))
SHOTS = sys.argv[3] if len(sys.argv) > 3 else None
failures = []


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_address[1]}/"


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def until(pg, js, ms=5000):
    for _ in range(ms // 50):
        if pg.evaluate(js):
            return True
        pg.wait_for_timeout(50)
    return False


SCREEN = """() => {
  const q = (s) => document.querySelector(s);
  const text = (s) => q(s)?.textContent.trim() ?? null;
  const all = (s) => [...document.querySelectorAll(s)];
  const sheet = q('.tree-sheet');
  const fields = {};
  for (const i of all('.tree-sheet input[name]')) if (i.type !== 'radio') fields[i.name] = i.value;
  return {
    signin: !!q('.tree-signin'),
    user: text('.tree-user'),
    edit: !!q('.tree-edit-toggle'),
    toggle: text('.tree-edit-toggle'),
    head: text('.tree-strip-sha'),
    note: text('.tree-strip-note'),
    cards: all('.ordine-node .ordine-name').map((n) => n.textContent.trim()),
    sheet: !!sheet,
    refused: all('.tree-sheet .tree-form .tree-reason').map((n) => n.dataset.rule).sort(),
    fields,
    fix: text('.tree-fix'),
    history: all('.tree-commit-subject').map((n) => n.textContent.trim()),
    undoRefused: all('.tree-commit .tree-reason').map((n) => n.dataset.rule).sort(),
    undoText: all('.tree-commit .tree-reason').map((n) => n.textContent).join(' '),
    diff: text('.tree-diff'),
    count: text('.tree-pick-count'),
    chips: all('.tree-chip').map((n) => n.textContent.trim()),
    historyFoot: text('.tree-history-foot'),
    members: all('.tree-sheet .tree-children li').map((n) => n.firstChild.textContent.trim()),
    auth: !!q('.tree-auth'),
    saveOff: !!q('.tree-sheet .tree-save') && all('.tree-sheet .tree-save').every((b) => b.disabled),
    dimmed: all('.ordine-node.tree-dim').length,
  };
}"""


def card(pg, name):
    return pg.evaluate(
        """(name) => { const n = [...document.querySelectorAll('.ordine-node')].find((c) =>
            c.querySelector('.ordine-name')?.textContent.trim() === name);
          if (!n) return false; n.querySelector('.ordine-pick').click(); return true; }""",
        name,
    )


def step(pg, s, tap):
    if "edit" in s:
        tap(".tree-edit-toggle")
        return until(pg, "!!document.querySelector('.tree-strip-sha')?.textContent")
    if "card" in s:
        ok = card(pg, s["card"])
        return ok and until(pg, "!!document.querySelector('.tree-sheet')")
    if "tab" in s:
        tap(f".tree-tab:text-is('{s['tab']}')")
        return True
    if "fill" in s:
        for k, v in s["fill"].items():
            pg.fill(f".tree-sheet input[name='{k}']", v)
        return True
    if "note" in s:
        pg.fill(".tree-sheet textarea[name='note']", s["note"])
        return True
    if "source" in s:
        src = s["source"]
        if src == "known":
            tap(".tree-sheet .tree-choice:has(input[value='known'])")
        elif "new" in src:
            tap(".tree-sheet .tree-choice:has(input[value='new'])")
            pg.fill(".tree-sheet input[name='kind']", src["new"]["kind"])
            pg.fill(".tree-sheet input[name='ref']", src["new"]["ref"])
        return True
    if "join" in s:
        pg.select_option(".tree-sheet select[name='join']", s["join"])
        return True
    if "diff" in s:
        return until(pg, f"document.querySelector('.tree-diff')?.textContent === {json.dumps(s['diff'])}", 2000)
    if "count" in s:
        return until(pg, f"document.querySelector('.tree-pick-count')?.textContent === {json.dumps(s['count'])}", 2000)
    if "pick" in s:
        return all(card(pg, name) for name in s["pick"])
    if "save" in s:
        tap(".tree-sheet .tree-save:not([disabled])")
        return until(
            pg,
            "!!document.querySelector('.tree-sheet .tree-refusal-head') "
            "|| /Live\\.$/.test(document.querySelector('.tree-strip-note')?.textContent ?? '')",
        )
    if "strip" in s:
        tap(f".tree-strip button:text-is('{s['strip']}')")
        return until(pg, "!!document.querySelector('.tree-sheet')") and (
            s["strip"] != "History" or until(pg, "!!document.querySelector('.tree-history-foot')?.textContent")
        )
    if "button" in s:
        tap(f".tree-sheet button:text-is('{s['button']}')")
        return until(pg, "!!document.querySelector('.tree-union-lists, .tree-sheet-new')")
    if "addTo" in s:
        for k, who in s["addTo"].items():
            pg.select_option(f".tree-sheet .tree-{k} select", label=who)
        return True
    if "rival" in s:
        r = s["rival"]
        return pg.evaluate("([p, b]) => window.treeMock.rival(p, b)", [r["path"], r["body"]]) == 200
    if "run" in s:
        pg.evaluate(f"window.treeMock.{s['run']}()")
        return True
    if "chip" in s:
        tap(f".tree-chip:text-is('{s['chip']}')")
        return until(pg, "document.querySelectorAll('.ordine-node.tree-dim').length > 0")
    if "undo" in s:
        n = s["undo"]
        before = pg.evaluate("document.querySelector('.tree-strip-sha')?.textContent")
        pg.locator(".tree-commit .tree-undo").nth(n).click()
        return until(
            pg,
            f"document.querySelector('.tree-commit .tree-reason') || "
            f"document.querySelector('.tree-strip-sha')?.textContent !== {json.dumps(before)}",
        )
    raise ValueError(f"unknown step {s}")


def screen_matches(name, got, want):
    if "control" in want:
        c = want["control"]
        seen = {"signin": got["signin"], "user": got["user"], "edit": got["edit"]}
        check(seen == c, f"{name}: the control by the title ({seen})")
    for key in ("head", "toggle", "sheet", "fix", "chips", "dimmed", "saveOff", "diff", "historyFoot", "members"):
        if key in want:
            w = want[key]
            if key == "fix":
                w = "Fix: " + ", ".join(f"{k} → {v}" for k, v in w.items())
            check(got[key] == w, f"{name}: {key} is {w!r} ({got[key]!r})")
    if "note" in want:
        check(got["note"] == want["note"], f"{name}: the strip says {want['note']!r} ({got['note']!r})")
    for c in want.get("cards", []):
        check(c in got["cards"], f"{name}: the map shows {c}")
    for c in want.get("gone", []):
        check(c not in got["cards"], f"{name}: the map no longer shows {c}")
    if "refused" in want:
        check(sorted(set(got["refused"])) == sorted(want["refused"]), f"{name}: refused for {want['refused']} ({got['refused']})")
    if "kept" in want:
        kept = {k: got["fields"].get(k) for k in want["kept"]}
        check(kept == want["kept"], f"{name}: the typed fields stay ({kept})")
    if "history" in want:
        check(got["history"][: len(want["history"])] == want["history"], f"{name}: History lists {want['history']} ({got['history']})")
    if "undoRefused" in want:
        check(sorted(set(got["undoRefused"])) == sorted(want["undoRefused"]), f"{name}: the undo is refused for {want['undoRefused']} ({got['undoRefused']})")
    if "undoNames" in want:
        check(want["undoNames"] in got["undoText"], f"{name}: the refusal names {want['undoNames']}")


with sync_playwright() as p:
    browser = p.chromium.launch()
    for setup in FIXTURE["setups"]:
        for row in FIXTURE["rows"]:
            name = f"{setup['name']}: {row['name']}"
            pg = browser.new_page(viewport=setup["viewport"], has_touch=setup["touch"], is_mobile=setup["touch"], color_scheme="dark")
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
            tap = (lambda sel: pg.tap(sel)) if setup["touch"] else (lambda sel: pg.click(sel))
            asked = []
            pg.on("request", lambda r: asked.append(r.url))
            who = f"&as={row['as']}" if row["as"] else ""
            if row.get("plain"):
                pg.goto(URL)
                pg.wait_for_load_state("networkidle")
            else:
                pg.goto(f"{URL}?edit=mock{who}{row.get('query', '')}")
                check(until(pg, "!!document.querySelector('.tree-auth')"), f"{name}: the control appears once the endpoint answers")
            for i, s in enumerate(row["steps"]):
                try:
                    done = step(pg, s, tap)
                except Exception as e:
                    done = False
                    print(f"     {type(e).__name__}: {str(e).splitlines()[0]}")
                check(done, f"{name}: step {i + 1} {json.dumps(s, ensure_ascii=False)}")
                if not done:
                    print("     screen:", json.dumps(pg.evaluate(SCREEN), ensure_ascii=False)[:600])
                    break
            pg.wait_for_timeout(200)
            got = pg.evaluate(SCREEN)
            screen_matches(name, got, row["expect"])
            if row["expect"].get("quiet"):
                strays = [u for u in asked if not (u == URL or u.startswith(URL + "assets/"))]
                check(strays == [] and not got["auth"], f"{name}: only the page's own files, no control ({strays}, control {got['auth']})")
            check(not errors, f"{name}: no page errors {errors}")
            if SHOTS:
                slug = "".join(ch if ch.isalnum() else "-" for ch in row["name"].lower())[:48].strip("-")
                pg.screenshot(path=os.path.join(SHOTS, f"{setup['name']}-{slug}.png"))
            pg.close()
    browser.close()

server.shutdown()
if failures:
    print(f"tree edit: FAILED ({len(failures)} failures)")
    sys.exit(1)
print("tree edit: ok")
