"""ordine's phone page in a real browser, row by row from
test/fixtures/ordine-phone.json: the full-page canvas through the lens, the
folded chrome and its menu, card-wide touch targets, the picked card kept
above the inspector sheet, the stale status, and the footer clamp."""
import json
import os
import sys

from playwright.sync_api import sync_playwright

PAGE = "file://" + os.path.abspath(sys.argv[1])
ROWS = json.load(open(sys.argv[2]))["rows"]

MEASURE = """(want) => {
  const q = s => document.querySelector(s), rect = n => n.getBoundingClientRect();
  const v = q('.ordine-viewport'), vr = rect(v), main = rect(q('main'));
  const nodes = [...document.querySelectorAll('.ordine-node')];
  const out = {};
  if ('fill' in want) out.fill = v.classList.contains('ordine-fill');
  if ('canvas' in want) out.canvas = vr.height / (innerHeight - Math.max(0, main.top));
  if ('chrome' in want) out.chrome = rect(q('.ordine-bar')).top - main.top <= 1;
  if ('bent' in want) out.bent = nodes.some(n => n.style.transform !== '');
  if ('target' in want) {
    let least = Infinity;
    for (const n of nodes) {
      const r = rect(n);
      if (r.left < vr.left || r.right > vr.right || r.top < vr.top || r.bottom > vr.bottom) continue;
      const pick = n.querySelector('.ordine-pick'), fold = n.querySelector('.ordine-fold');
      const spots = [[r.left + r.width / 2, r.top + r.height / 2]];
      if (fold) { const f = rect(fold); spots.push([f.left + f.width / 2, f.top + f.height / 2]); }
      const one = spots.every(([x, y]) => document.elementFromPoint(x, y)?.closest('.ordine-pick') === pick);
      least = Math.min(least, one ? Math.min(r.width, r.height) : 0);
    }
    out.target = least;
  }
  if ('clear' in want) {
    const n = q(`.ordine-node[data-role="${want.clear}"]`), r = rect(n), d = rect(q('.ordine-details'));
    out.clear = r.bottom <= d.top + .5 && r.top >= vr.top - .5;
  }
  if ('status' in want) {
    const s = q('.ordine-status'), r = rect(s);
    const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 20), r.top + r.height / 2);
    const shown = r.height > 1 && r.top >= 0 && r.bottom <= innerHeight && !!hit && s.contains(hit);
    out.status = shown ? s.textContent.slice(0, want.status.length) : null;
  }
  if ('menu' in want) {
    const input = q('.ordine-find input'), f = rect(input), l = rect(q('.ordine-legend'));
    const hit = document.elementFromPoint(f.left + f.width / 2, f.top + f.height / 2);
    out.menu = f.height >= 44 && hit === input && l.height > 1;
  }
  if ('clamp' in want) {
    const lines = nodes.filter(n => n.querySelector('.ordine-fold'))
      .map(n => getComputedStyle(n.querySelector('.ordine-summary')).webkitLineClamp);
    out.clamp = lines.length && lines.every(l => l === lines[0]) ? lines[0] : lines.join(',');
  }
  return out;
}"""


def met(got, want):
    bad = {}
    for k, w in want.items():
        g = got.get(k)
        if k in ("canvas", "target"):
            if not (g is not None and g >= w):
                bad[k] = (g, w)
        elif k == "clear":
            if g is not True:
                bad[k] = (g, w)
        elif g != w:
            bad[k] = (g, w)
    return bad


failures = 0
with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox"])
    for row in ROWS:
        opts = {"viewport": row["viewport"]}
        if row["touch"]:
            opts.update({"is_mobile": True, "has_touch": True, "device_scale_factor": 2})
        pg = b.new_page(**opts)
        pg.goto(PAGE)
        pg.wait_for_selector(".ordine-shell:not([hidden])")
        act = (lambda loc: loc.tap()) if row["touch"] else (lambda loc: loc.click())
        for step in row["steps"]:
            if step == "map":
                tab = pg.get_by_role("button", name="Command map")
                if tab.get_attribute("aria-pressed") != "true":
                    act(tab)
            elif step.startswith("tap:"):
                n = pg.locator(f'.ordine-node[data-role="{step[4:]}"]')
                r = n.bounding_box()
                pg.touchscreen.tap(r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
            elif step == "stale":
                pg.evaluate("order.update({ status: 'stale' })")
            elif step == "menu":
                act(pg.get_by_role("button", name="Menu", exact=True))
            pg.wait_for_timeout(400)
        bad = met(pg.evaluate(MEASURE, row["expect"]), row["expect"])
        if bad:
            failures += 1
            print(f"FAIL {row['name']}: {bad}")
        else:
            print(f"- {row['name']}")
        pg.close()
    b.close()
print("ordine phone:", "ok" if not failures else f"FAILED ({failures} failures)")
sys.exit(1 if failures else 0)
