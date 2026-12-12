import json
import os
import sys

from playwright.sync_api import sync_playwright

root = os.path.abspath(sys.argv[1])
fixture = json.load(open(sys.argv[2]))
report = sys.argv[3] if len(sys.argv) > 3 else None

MEASURE = """([sel]) => {
  const cv = document.createElement("canvas"); cv.width = cv.height = 1;
  const cx = cv.getContext("2d", { willReadFrequently: true });
  const rgba = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = "#000"; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3]));
  const ground = (el) => { const layers = [];
    for (let n = el; n; n = n.parentElement) { const c = rgba(getComputedStyle(n).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] === 1) break; }
    return layers.reverse().reduce((acc, c) => over(c, acc), [255, 255, 255]); };
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  return [...document.querySelectorAll(".tg-cell")].map((cell) => {
    const el = cell.querySelector(sel);
    if (!el) return { theme: cell.dataset.theme, scheme: cell.dataset.scheme, missing: true };
    const bg = ground(el); const fg = over(rgba(getComputedStyle(el).color), bg);
    const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    return { theme: cell.dataset.theme, scheme: cell.dataset.scheme, ratio: (a + 0.05) / (b + 0.05) };
  });
}"""

fails, table = [], []
with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    page.goto("file://" + os.path.join(root, fixture["page"]))
    page.wait_for_selector(".tg-cell")
    cells = page.evaluate("[...document.querySelectorAll('.tg-cell')].map((c) => [c.dataset.theme, c.dataset.scheme, getComputedStyle(c).backgroundColor])")
    want_cells = [[t, s] for t in fixture["themes"] for s in fixture["schemes"]]
    assert [c[:2] for c in cells] == want_cells, f"one cell per theme and scheme: {cells}"
    for theme, scheme, bg in cells:
        want = fixture["grounds"].get(theme, {}).get(scheme)
        assert want is None or bg == want, f"{theme} {scheme} ground is {bg}, want {want}"
    for row in fixture["rows"]:
        for m in page.evaluate(MEASURE, [row["selector"]]):
            assert not m.get("missing"), f"{row['what']} missing in {m['theme']} {m['scheme']}"
            table.append((row["part"], row["what"], m["theme"], m["scheme"], round(m["ratio"], 2)))
            if m["ratio"] < row["min"]:
                fails.append(f"{row['what']} in {m['theme']} {m['scheme']}: {m['ratio']:.2f} < {row['min']}")
    browser.close()

if report:
    json.dump(table, open(report, "w"), indent=0)
for line in fails:
    print("FAIL", line)
assert not fails, f"{len(fails)} pieces of text below their contrast rule"
print(f"themes: ok, {len(table)} measurements")
