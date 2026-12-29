"""Bug 4, the tree: figaro web's topology mirrors the pager's l pit.

Fixtures come from tmux captures of figaro 0.102.6 on an isolated daemon
(fixtures/tree-parity/tree-*.txt, the pit after each key) and
tree-parity/forms.json, that daemon's @troupe and @arias forms: roles held by
figaros, a role under a role, forks two deep. The test serves the same forms
from the fake endpoint, attends the same aria, presses the same keys and compares
every row with the pager's: depth, text, the here mark and the cursor. The
pager draws guides as characters; the web draws them as DOM, and its row text
carries none.
"""
import os
import re

from kit import BOX_DRAWING, Endpoint, Report, bundle_arg, fixture, until

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
FIXTURE = os.path.join(HERE, "fixtures", "tree-parity", "forms.json")
STEPS = [("open", []), ("j", ["j"]), ("jj", ["j", "j"]), ("h", ["h"]), ("h-close", ["h"]), ("l", ["l"]), ("k", ["k"]), ("G", ["G"]), ("gg", ["g", "g"])]


def open_tree(pg):
    if not pg.locator(".zr-pit[data-snap='half'], .zr-pit[data-snap='full']").count():
        pg.locator(".zr-pit-knob").focus()
        pg.keyboard.press("Enter")
        pg.wait_for_selector(".zr-pit[data-snap='half']")
    pg.locator(".zr-pit-row[data-action='tree']").click()
    pg.wait_for_selector(".fw-topology [role=treeitem]", timeout=10000)


ROWS_JS = """() => [...document.querySelectorAll('.fw-topology [role=treeitem]')].map((r) => {
  const label = r.querySelector('.zr-tree-label');
  const box = label ? label.getBoundingClientRect() : null;
  return {
    depth: Number(r.getAttribute('aria-level')) - 1,
    text: [...r.childNodes].filter((n) => !(n.classList && n.classList.contains('zr-tree-mark'))).map((n) => (n.classList && n.classList.contains('zr-tree-here') ? '  ' : '') + n.textContent).join(''),
    here: r.hasAttribute('data-here'),
    cursor: r.hasAttribute('data-cursor'),
    expanded: r.getAttribute('aria-expanded'),
    left: box ? box.left : null,
  };
})"""


def handles(topo):
    out = {}

    def walk(level):
        for label, row in level.items():
            out[row.get("id")] = label
            walk(row.get("forks", {}))

    walk(topo["arias"]["arias"])
    return {name: out[i] for name, i in topo["ids"].items()}


def pager(name):
    rows = []
    with open(os.path.join(HERE, "fixtures", "tree-parity", "tree-" + name + ".txt")) as fh:
        for ln in fh:
            ln = ln.rstrip("\n")
            if not ln.strip():
                continue
            m = re.match(r"^((?:[│ ]  |   )*(?:├─ |└─ ))?(.*)$", ln[2:])
            rows.append({"depth": len(m.group(1) or "") // 3, "text": m.group(2), "here": "●" in m.group(2), "cursor": ln.startswith("▸")})
    return rows


def compare(rep, want_rows, got_rows, where):
    rep.check(len(got_rows) == len(want_rows), "%s: %d rows, the pager draws %d: %s" % (where, len(got_rows), len(want_rows), [g["text"] for g in got_rows]))
    for i, (w, g) in enumerate(zip(want_rows, got_rows)):
        at = "%s row %d" % (where, i)
        for k in ("depth", "text", "here", "cursor"):
            rep.check(g[k] == w[k], "%s: %s %r, the pager has %r" % (at, k, g[k], w[k]))
        bad = [c for c in g["text"] if c in BOX_DRAWING]
        rep.check(not bad, "%s: guide characters in the row text %r" % (at, g["text"]))
    for i in range(1, len(got_rows)):
        a, b = got_rows[i - 1], got_rows[i]
        if b["depth"] > a["depth"] and a["left"] is not None and b["left"] is not None:
            rep.check(b["left"] > a["left"], "%s: row %d is not indented past its parent (%s vs %s)" % (where, i, b["left"], a["left"]))
            rep.check(a["expanded"] == "true", "%s: row %d has children on screen and aria-expanded=%r" % (where, i - 1, a["expanded"]))


def main():
    bundle = bundle_arg()
    rep = Report("wave1 tree")
    topo = fixture("tree-parity/forms.json")
    handle = handles(topo)
    endpoint = Endpoint(bundle, 15, FIXTURE)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for width, height in ((1280, 800), (390, 844)):
                pg = browser.new_page(viewport={"width": width, "height": height})

                def keys():
                    pg.goto(endpoint.url + "#/gluck/" + topo["attend"])
                    pg.wait_for_selector(".nodi-turn", timeout=10000)
                    open_tree(pg)
                    pg.wait_for_timeout(800)
                    pg.locator(".fw-topology").focus()
                    for name, ks in STEPS:
                        for k in ks:
                            pg.keyboard.press(k)
                        pg.wait_for_timeout(150)
                        compare(rep, pager(name), pg.evaluate(ROWS_JS), "%d %s" % (width, name))

                rep.run("%dpx: rows on open and after j k h l G gg match the pager's l" % width, keys)

                def kill_and_attend():
                    pg.locator(".fw-topology").focus()
                    pg.keyboard.press("G")
                    pg.keyboard.press("x")
                    until(pg, "document.body.innerText.includes('press x again to kill %s')" % handle["fork1"], 3000)
                    pg.keyboard.press("k")
                    pg.keyboard.press("Enter")
                    until(pg, "location.hash.endsWith('%s')" % topo["ids"]["fork0"], 5000)
                    open_tree(pg)
                    got = pg.evaluate(ROWS_JS)
                    here = [r["text"].split(" ")[0] for r in got if r["here"] and r["depth"] > 1]
                    rep.check(here == [handle["fork0"]], "%d: after Enter the here mark sits on the attended aria only: %s" % (width, here))

                rep.run("%dpx: x arms a kill and Enter attends the cursor row" % width, kill_and_attend)
                pg.close()
            browser.close()
    finally:
        endpoint.stop()
    rep.finish()


main()
