#!/usr/bin/env python3
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from playwright.sync_api import sync_playwright
from stack import MAIN, STORE, Stack

PROFILES = {
    "webkit-390": ("webkit", dict(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)),
    "chromium-390": ("chromium", dict(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)),
    "chromium-1280": ("chromium", dict(viewport={"width": 1280, "height": 800})),
    "webkit-1280": ("webkit", dict(viewport={"width": 1280, "height": 800})),
}

VIEWS = ["state", "tree", "models", "recent", "asks", "queue", "outfits", "fork-at"]

TARGETS = """(coarse) => {
  const layer = document.querySelector('[aria-modal="true"]') || document;
  const out = [];
  for (const el of layer.querySelectorAll('a[href], button:not(:disabled), summary, input, textarea, select, [role=button], [tabindex="0"]')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const st = getComputedStyle(el);
    if (st.visibility === 'hidden') continue;
    if (el.closest('p, li > span, .nodi-p') && el.tagName === 'A') continue;
    const floor = coarse ? 44 : 24;
    if (r.width >= floor - 0.5 && r.height >= floor - 0.5) continue;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const mine = (x, y) => { const h = document.elementFromPoint(x, y); return !!h && (h === el || el.contains(h)); };
    const reach = (dx, dy) => { let d = 0; while (d < 40 && mine(cx + dx * (d + 1), cy + dy * (d + 1))) d++; return d; };
    const w = mine(cx, cy) ? reach(-1, 0) + reach(1, 0) + 1 : 0, h = mine(cx, cy) ? reach(0, -1) + reach(0, 1) + 1 : 0;
    if (w >= floor - 1 && h >= floor - 1) continue;
    out.push({ cls: String(el.className.baseVal ?? el.className).split(' ')[0] || el.tagName, w: Math.round(r.width), h: Math.round(r.height), hitW: w, hitH: h, name: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30) });
  }
  return out;
}"""

FOCUS = """() => {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const r = el.getBoundingClientRect();
  const st = getComputedStyle(el);
  const cx = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), cy = Math.min(innerHeight - 1, Math.max(0, r.top + Math.min(r.height / 2, 10)));
  const hit = document.elementFromPoint(cx, cy);
  const offscreen = r.bottom < 0 || r.top > innerHeight;
  const covered = !offscreen && hit && hit !== el && !el.contains(hit) && !hit.contains(el);
  const ring = (st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) > 0) || (st.boxShadow && st.boxShadow !== 'none');
  return { cls: String(el.className.baseVal ?? el.className).split(' ')[0] || el.tagName, name: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30), covered: !!covered, by: covered ? String(hit.className.baseVal ?? hit.className).split(' ')[0] || hit.tagName : null, offscreen, ring };
}"""

STATE = """() => ({
  modal: [...document.querySelectorAll('[aria-modal="true"]')].map(e => e.getAttribute('aria-label') || e.className.split(' ')[0]),
  pit: document.querySelector('.zr-pit')?.getAttribute('data-snap') ?? null,
  title: document.querySelector('.fw-pit-title')?.textContent ?? null,
  wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
})"""


def axe(pg, path):
    if not pg.evaluate("() => !!window.axe"):
        pg.add_script_tag(path=path)
    res = pg.evaluate("async () => { const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } }); return { v: r.violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, at: v.nodes[0].target.join(' ') })), inc: r.incomplete.map(v => v.id + ':' + v.nodes.length) }; }")
    return res


def tabs(pg, n=18, key="Tab"):
    seen = []
    for _ in range(n):
        pg.keyboard.press(key)
        f = pg.evaluate(FOCUS)
        if f:
            seen.append(f)
    return {"stops": len(seen), "covered": [f for f in seen if f["covered"]], "noring": sorted({f["cls"] for f in seen if not f["ring"]}), "left_layer": pg.evaluate("() => { const m = document.querySelector('[aria-modal=\"true\"]'); return !!m && !m.contains(document.activeElement); }")}


def command(pg, line):
    box = pg.locator("textarea.zr-input")
    box.click()
    box.fill("")
    box.type(":")
    box.type(line)
    box.press("Enter")
    pg.wait_for_timeout(600)


def close_all(pg):
    for _ in range(3):
        if not pg.evaluate("() => !!document.querySelector('[aria-modal=\"true\"]')"):
            return
        pg.keyboard.press("Escape")
        pg.wait_for_timeout(250)


def snap(pg, out, prof, name, coarse, axe_path, rep, keys=True):
    r = {"state": pg.evaluate(STATE), "axe": axe(pg, axe_path), "small": pg.evaluate(TARGETS, coarse)}
    if keys:
        r["tab"] = tabs(pg)
    pg.screenshot(path=os.path.join(out, f"{prof}-{name}.png"))
    rep[name] = r


def run(bundle, out, axe_path, only):
    os.makedirs(out, exist_ok=True)
    rep = {}
    st = Stack(bundle, step=15, endpoint_flags=("--history", 80, "--figaros", 40), store=STORE)
    try:
        with sync_playwright() as pw:
            for prof, (engine, opts) in PROFILES.items():
                if only and prof not in only:
                    continue
                coarse = bool(opts.get("has_touch"))
                b = getattr(pw, engine).launch()
                for scheme in ("dark", "light"):
                    ctx = b.new_context(color_scheme=scheme, bypass_csp=True, **opts)
                    pg = ctx.new_page()
                    pg.goto(st.url + "#/" + STORE + "/" + MAIN)
                    pg.wait_for_function("() => document.querySelectorAll('.nodi-turn').length >= 3", timeout=30000)
                    pg.wait_for_timeout(800)
                    r = rep.setdefault(prof + "-" + scheme, {})
                    snap(pg, out, prof + "-" + scheme, "rest", coarse, axe_path, r, keys=False)
                    if scheme == "dark":
                        r["rest"]["tab"] = tabs(pg, 40)
                    if scheme == "light":
                        ctx.close()
                        continue
                    pg.locator("textarea.zr-input").click()
                    pg.locator("textarea.zr-input").type(":")
                    pg.wait_for_timeout(300)
                    snap(pg, out, prof, "command-mode", coarse, axe_path, r, keys=False)
                    pg.locator("textarea.zr-input").fill("")
                    pg.keyboard.press("Escape")
                    command(pg, "help")
                    snap(pg, out, prof, "help", coarse, axe_path, r)
                    close_all(pg)
                    pg.locator(".zr-pit-knob").click()
                    pg.wait_for_timeout(700)
                    snap(pg, out, prof, "pit", coarse, axe_path, r)
                    r["pit"]["back"] = tabs(pg, 30, "Shift+Tab")
                    for v in VIEWS:
                        close_all(pg)
                        pg.locator(".zr-pit-knob").click()
                        pg.wait_for_timeout(600)
                        row = pg.locator(f".fw-pit [data-action='{v}']")
                        if not row.count() or row.first.is_disabled():
                            r[v] = {"skipped": "no row or disabled"}
                            continue
                        row.first.click()
                        pg.wait_for_timeout(900)
                        snap(pg, out, prof, v, coarse, axe_path, r)
                        pg.locator(".fw-pit-back").first.focus()
                        pg.keyboard.press("Escape")
                        pg.wait_for_timeout(300)
                        r[v]["after_escape"] = pg.evaluate(STATE)
                    ctx.close()
                b.close()
    finally:
        st.stop()
    json.dump(rep, open(os.path.join(out, "surfaces.json"), "w"), indent=1)
    return rep


def summary(rep):
    lines = []
    for prof, states in rep.items():
        for name, r in states.items():
            if "skipped" in r:
                lines.append(f"{prof} {name}: skipped")
                continue
            v = ", ".join(f"{x['id']}({x['impact']},{x['n']})" for x in r["axe"]["v"]) or "-"
            small = len(r["small"])
            tab = r.get("tab", {})
            cov = len(tab.get("covered", []))
            esc = r.get("after_escape")
            back = r.get("back")
            if back:
                cov = f"{cov} back {len(back['covered'])}"
            lines.append(f"{prof} {name}: axe {v} | small {small} | covered {cov} | noring {','.join(tab.get('noring', [])) or '-'} | left {tab.get('left_layer')} | wide {r['state']['wide']}" + (f" | esc -> {esc['pit']} {esc['title']!r}" if esc else ""))
    return "\n".join(lines)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("bundle")
    ap.add_argument("out")
    ap.add_argument("--axe", default=os.environ.get("AXE"))
    ap.add_argument("--only", nargs="*")
    a = ap.parse_args()
    print(summary(run(a.bundle, a.out, a.axe, a.only)))
