"""C3: the play icon shows on every turn that has spoken output, and only then.

Every unparked finished turn with prose has exactly one visible play icon in its
head, the same size on every turn, in the same place on the line, in normal and
hands-free mode and at both viewports. A turn with no prose has none.
"""
import os

from kit import Door, Report, bundle_arg, fixture, until

from playwright.sync_api import sync_playwright

MAIN = "c0ffee01" * 4
ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "assets", "v2")
SPEC = fixture("play-button.json")

LOOK = """(sel) => { const b = document.querySelector(sel); const r = b.getBoundingClientRect(); const cs = getComputedStyle(b);
  return { w: r.width, h: r.height, border: parseFloat(cs.borderTopWidth), bg: cs.backgroundColor }; }"""

RATIOS = """([sel, parts]) => {
  const px = (c) => { const k = document.createElement('canvas').getContext('2d'); k.fillStyle = '#000'; k.fillStyle = c; k.fillRect(0, 0, 1, 1); return [...k.getImageData(0, 0, 1, 1).data]; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const e = document.querySelector(sel);
  let n = e.parentElement, ground = null;
  while (n && n.nodeType === 1) { const bg = getComputedStyle(n).backgroundColor; const c = px(bg); if (bg !== 'rgba(0, 0, 0, 0)' && c[3] > 0) { ground = c; break; } n = n.parentElement; }
  const g = lum(ground || [255, 255, 255, 255]);
  return Object.fromEntries(parts.map((p) => { const l = lum(px(getComputedStyle(e).getPropertyValue(p))); return [p, +((Math.max(l, g) + 0.05) / (Math.min(l, g) + 0.05)).toFixed(2)]; }));
}"""

FACTS = """() => [...document.querySelectorAll('.nodi-turn')].filter((t) => !t.hasAttribute('data-parked')).map((t) => {
  const icons = [...t.querySelectorAll('.nodi-turn-head .fw-play-icon')];
  const head = t.querySelector('.nodi-turn-head').getBoundingClientRect();
  const b = icons[0] && icons[0].getBoundingClientRect();
  return { turn: t.dataset.turn, state: t.dataset.state, prose: t.querySelectorAll('.nodi-prose').length, icons: icons.length,
           shown: !!b && b.width > 0 && b.height > 0 && getComputedStyle(icons[0]).visibility !== 'hidden',
           w: b && Math.round(b.width), h: b && Math.round(b.height), mid: b && Math.round(b.y + b.height / 2 - head.y) };
})"""


def main():
    bundle = bundle_arg()
    rep = Report("wave1 play icon")
    door = Door(bundle, 15)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for width, height in ((390, 844), (1280, 800)):
                ctx = browser.new_context(viewport={"width": width, "height": height}, is_mobile=width < 600, has_touch=width < 600)
                pg = ctx.new_page()

                def run():
                    pg.goto(door.url + "#/gluck/" + MAIN)
                    until(pg, "document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'", 15000)
                    pg.wait_for_selector(".nodi-turn .nodi-turn-head")
                    pg.wait_for_timeout(800)
                    for mode in ("normal", "hands-free"):
                        if mode == "hands-free":
                            pg.locator(".zr-pit-knob").focus()
                            pg.keyboard.press("Enter")
                            pg.wait_for_selector(".zr-pit[data-snap='half']")
                            pg.locator(".fw-hands").click()
                            pg.keyboard.press("Escape")
                            pg.wait_for_selector(".zr-pit[role=dialog]", state="detached")
                            pg.wait_for_timeout(400)
                        facts = pg.evaluate(FACTS)
                        rep.check(len(facts) >= 2, "%s %s: turns are drawn" % (width, mode))
                        for f in facts:
                            want = 1 if f["state"] == "done" and f["prose"] else 0
                            rep.check(f["icons"] == want, "%s %s turn %s: %d play icons, want %d: %s" % (width, mode, f["turn"], f["icons"], want, f))
                            if want:
                                rep.check(f["shown"], "%s %s turn %s: the icon is visible: %s" % (width, mode, f["turn"], f))
                        sized = {(f["w"], f["h"], f["mid"]) for f in facts if f["icons"]}
                        rep.check(len(sized) == 1, "%s %s: every icon has the same size and place: %s" % (width, mode, sized))

                def two():
                    nonlocal pg
                    ctx.add_init_script("window.__plays = []; const p = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { window.__plays.push(this.src.split('/').slice(-2).join('/').split('?')[0]); return p.call(this); };")
                    pg = ctx.new_page()
                    pg.goto(door.url + "#/gluck/" + MAIN)
                    until(pg, "document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'", 15000)
                    pg.wait_for_selector(".nodi-turn[data-turn='26'] .nodi-turn-head")
                    pg.wait_for_timeout(800)
                    t = ".nodi-turn[data-turn='26']"
                    rep.check(pg.locator(t + " [data-action='play']").count() == 2, "%d: two play buttons on a turn with output, none under the inquiry (got %d)" % (width, pg.locator(t + " [data-action='play']").count()))
                    labels = pg.evaluate("[...document.querySelectorAll(\"%s [data-action='play']\")].map((b) => [b.getAttribute('aria-label'), b.textContent.trim()])" % t)
                    rep.check(labels == [["Play reply", "\uf028"], ["Play reply", "\uf028"]], "%d: top and under the output, unlabelled but for aria: %s" % (width, labels))
                    sizes = pg.evaluate("""(() => {
                      const out = [];
                      for (const b of document.querySelectorAll("%s [data-action='play']")) {
                        const r = b.getBoundingClientRect();
                        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
                        for (let y = Math.floor(r.y) - 20; y <= r.bottom + 20; y++) for (let x = Math.floor(r.x) - 20; x <= r.right + 20; x++) {
                          const e = document.elementFromPoint(x + 0.5, y + 0.5);
                          if (e && (e === b || b.contains(e))) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
                        }
                        const cs = getComputedStyle(b); const ink = b.querySelector('.zr-ink'); out.push({ w: r.width, h: r.height, outer: r.height + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom), glyph: ink ? parseFloat(getComputedStyle(ink).fontSize) : 0, hitW: x1 - x0, hitH: y1 - y0 });
                      }
                      return out;
                    })()""" % t)
                    for z in sizes:
                        rep.check(z["glyph"] <= 28 and z["outer"] <= 36, "%d: a play button is compact: glyph %spx, takes %spx of height" % (width, z["glyph"], z["outer"]))
                        rep.check(z["w"] >= 44 and z["h"] >= 44, "%d: its tap area is generous, %sx%s" % (width, z["w"], z["h"]))
                    pg.locator(t + " .nodi-turn-head [data-action='play']").click()
                    pg.wait_for_timeout(4000)
                    plays = pg.evaluate("window.__plays")
                    rep.check(len(plays) >= 1 and all(p.endswith("/out") for p in plays), "%d: the top button plays the output alone: %s" % (width, plays))
                    pg.evaluate("window.__plays.length = 0")
                    pg.locator(t + " .fw-output-play [data-action='play']").click()
                    pg.wait_for_timeout(1500)
                    plays = pg.evaluate("window.__plays")
                    rep.check(len(plays) == 1 and plays[0].endswith("/out"), "%d: the button under the output plays only the output: %s" % (width, plays))

                def look():
                    nonlocal pg
                    pg = ctx.new_page()
                    for theme in SPEC["contrast"]["themes"]:
                        pg.route("**/assets/z2-theme-%s.css" % theme, lambda route, request, t=theme: route.fulfill(path=os.path.join(ASSETS, "z2-theme-%s.css" % t), content_type="text/css"))
                    pg.goto(door.url + "#/gluck/" + MAIN)
                    until(pg, "document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'", 15000)
                    t = ".nodi-turn[data-turn='%d'] " % SPEC["turn"]
                    pg.wait_for_selector(t + SPEC["controls"][1])
                    pg.locator(t + SPEC["controls"][1]).scroll_into_view_if_needed()
                    pg.wait_for_timeout(500)
                    for c in SPEC["controls"]:
                        got = pg.evaluate(LOOK, t + c)
                        rep.check(SPEC["box"]["min"] <= got["w"] <= SPEC["box"]["max"] and SPEC["box"]["min"] <= got["h"] <= SPEC["box"]["max"], "%d %s: a %s-%s px box, got %sx%s" % (width, c, SPEC["box"]["min"], SPEC["box"]["max"], got["w"], got["h"]))
                        rep.check(got["w"] >= SPEC["hit"] and got["h"] >= SPEC["hit"], "%d %s: at least a %d px target" % (width, c, SPEC["hit"]))
                        rep.check(got["border"] == SPEC["border"], "%d %s: a %d px outline, got %s" % (width, c, SPEC["border"], got["border"]))
                        rep.check((got["bg"] in ("rgba(0, 0, 0, 0)", "transparent")) != SPEC["filled"], "%d %s: no fill at rest, got %s" % (width, c, got["bg"]))
                    for theme in SPEC["contrast"]["themes"]:
                        for scheme in SPEC["contrast"]["schemes"]:
                            pg.evaluate("""([theme, scheme]) => new Promise((done) => {
                              document.querySelectorAll('link[data-look]').forEach((l) => l.remove());
                              document.documentElement.setAttribute('data-scheme', scheme);
                              document.documentElement.style.colorScheme = scheme;
                              const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'assets/z2-theme-' + theme + '.css'; l.dataset.look = '';
                              l.onload = done; l.onerror = done; document.head.appendChild(l); })""", [theme, scheme])
                            for c in SPEC["controls"]:
                                for part, ratio in pg.evaluate(RATIOS, [t + c, SPEC["contrast"]["parts"]]).items():
                                    rep.check(ratio >= SPEC["contrast"]["min"], "%d %s %s %s: %s contrast %s, want %s" % (width, theme, scheme, c, part, ratio, SPEC["contrast"]["min"]))
                    pg.close()

                rep.run("play icon at %dx%d" % (width, height), run)
                rep.run("play button look and contrast at %dx%d" % (width, height), look)
                rep.run("two play buttons at %dx%d" % (width, height), two)
                ctx.close()
            browser.close()
    finally:
        door.stop()
    rep.finish()


main()
