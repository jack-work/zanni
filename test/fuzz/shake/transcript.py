#!/usr/bin/env python3
import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from playwright.sync_api import sync_playwright
from stack import MAIN, STORE, Stack

LANE = "c0ffee02" * 4

PROFILES = {
    "webkit-390": ("webkit", dict(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)),
    "chromium-390": ("chromium", dict(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)),
    "chromium-1280": ("chromium", dict(viewport={"width": 1280, "height": 800})),
    "webkit-1280": ("webkit", dict(viewport={"width": 1280, "height": 800})),
    "chromium-320": ("chromium", dict(viewport={"width": 320, "height": 640}, device_scale_factor=2, is_mobile=True, has_touch=True)),
}

TARGETS = """() => {
  const out = [];
  for (const el of document.querySelectorAll('.nodi-turns a, .nodi-turns button, .nodi-turns summary, .zr-latest, .fw-older, .fw-subbar a, .fw-subbar button')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cls = (el.className && el.className.baseVal === undefined ? el.className : '') || el.tagName.toLowerCase();
    out.push({ cls: String(cls).split(' ')[0] || el.tagName, tag: el.tagName, w: Math.round(r.width), h: Math.round(r.height), name: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40) });
  }
  const by = {};
  for (const o of out) {
    const k = o.tag + '.' + o.cls;
    const b = by[k] || (by[k] = { n: 0, minW: 1e9, minH: 1e9, sample: o.name });
    b.n++; b.minW = Math.min(b.minW, o.w); b.minH = Math.min(b.minH, o.h);
  }
  return by;
}"""

OVERFLOW = """() => {
  const sc = document.querySelector('[data-zr-scroll]');
  const vw = document.documentElement.clientWidth;
  const wide = [];
  for (const el of document.querySelectorAll('.nodi-turns *')) {
    const r = el.getBoundingClientRect();
    if (r.width && r.right > vw + 1) {
      let p = el.parentElement, clipped = false;
      while (p && p !== sc) { const s = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) { const pr = p.getBoundingClientRect(); if (pr.right <= vw + 1) { clipped = true; break; } } p = p.parentElement; }
      if (!clipped) wide.push({ cls: String(el.className).split(' ')[0] || el.tagName, right: Math.round(r.right) });
    }
  }
  return { docScrollW: document.documentElement.scrollWidth, vw, scScrollW: sc ? sc.scrollWidth : 0, scClientW: sc ? sc.clientWidth : 0, wide: wide.slice(0, 15), wideCount: wide.length };
}"""

SPACING = """() => {
  const s = document.createElement('style');
  s.textContent = '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }';
  document.head.appendChild(s);
}"""

CLIPPED = """() => {
  const out = [];
  for (const el of document.querySelectorAll('.nodi-turns *')) {
    const st = getComputedStyle(el);
    if (!/(hidden|clip)/.test(st.overflowX + st.overflowY)) continue;
    if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) out.push({ cls: String(el.className).split(' ')[0] || el.tagName, sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight, text: (el.textContent || '').slice(0, 50) });
  }
  return out.slice(0, 20);
}"""

GLYPHS = """() => {
  const out = [];
  const walker = document.createTreeWalker(document.querySelector('.nodi-turns') || document.body, NodeFilter.SHOW_TEXT);
  const re = /[\\u0394\\u2442\\u25cf\\u270e\\u21b3\\u2713\\u2717\\u2715\\u00d7\\u26a0\\u25b6\\u25a0\\u2020]/;
  const seen = {};
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const m = n.data.match(re);
    if (!m) continue;
    let el = n.parentElement, named = false, hidden = false;
    for (let p = el; p; p = p.parentElement) { if (p.getAttribute('aria-label')) { named = true; break; } if (p.getAttribute('aria-hidden') === 'true') { hidden = true; break; } }
    const k = m[0] + ' in ' + (String(el.className).split(' ')[0] || el.tagName);
    if (!seen[k]) seen[k] = { glyph: m[0], where: String(el.className).split(' ')[0], named, hidden, n: 0 };
    seen[k].n++;
  }
  return Object.values(seen);
}"""

FOCUS = """async (n) => {
  const out = [];
  return out;
}"""

LIVE = """() => {
  const regions = [...document.querySelectorAll('[aria-live], [role=status], [role=log], [role=alert]')].map(e => ({ tag: e.tagName, cls: String(e.className).split(' ')[0], live: e.getAttribute('aria-live'), role: e.getAttribute('role'), inTranscript: !!e.closest('.nodi-turns') }));
  const list = document.querySelector('.nodi-turns');
  const turn = document.querySelector('.nodi-turn');
  const heads = document.querySelectorAll('.nodi-turns h1, .nodi-turns h2, .nodi-turns h3, .nodi-turns [role=heading]').length;
  return { regions, listRole: list && list.tagName, turnRole: turn && (turn.getAttribute('role') || turn.tagName), headingsInTranscript: heads, turnHeadIsHeading: !!document.querySelector('.nodi-turn-head h2, .nodi-turn-head h3, .nodi-turn-head [role=heading]') };
}"""


def wait_turns(page, n=3, timeout=20000):
    page.wait_for_function("(n) => document.querySelectorAll('.nodi-turn').length >= n", arg=n, timeout=timeout)


def axe(page, axe_js):
    page.add_script_tag(content=axe_js)
    res = page.evaluate("""async () => {
      const r = await axe.run(document.querySelector('.fw-pane-inner') || document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } });
      const pick = (v) => ({ id: v.id, impact: v.impact, help: v.help, n: v.nodes.length, sample: v.nodes.slice(0, 4).map(n => ({ target: n.target.join(' '), summary: (n.failureSummary || '').slice(0, 240) })) });
      return { violations: r.violations.map(pick), incomplete: r.incomplete.map(pick) };
    }""")
    return res


def tab_order(page, steps=40):
    page.evaluate("() => { const h = document.querySelector('.fw-h1'); h && h.focus(); }")
    seq = []
    for _ in range(steps):
        page.keyboard.press("Tab")
        seq.append(page.evaluate("""() => { const a = document.activeElement; if (!a) return null; const t = a.closest('.nodi-turn'); const r = a.getBoundingClientRect(); return { tag: a.tagName, cls: String(a.className).split(' ')[0], name: (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 30), turn: t ? t.dataset.turn : null, inView: r.bottom > 0 && r.top < innerHeight, focusRing: getComputedStyle(a).outlineStyle !== 'none' || getComputedStyle(a).boxShadow !== 'none' }; }"""))
    return seq


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("bundle")
    ap.add_argument("--out", default="test-results/shake-transcript")
    ap.add_argument("--axe", required=True)
    ap.add_argument("--profiles", default=",".join(PROFILES))
    args = ap.parse_args()
    axe_js = open(args.axe).read()
    os.makedirs(args.out, exist_ok=True)
    report = {}
    st = Stack(args.bundle, step=15, store=STORE)
    try:
        with sync_playwright() as pw:
            for name in args.profiles.split(","):
                engine, opts = PROFILES[name]
                for motion in ("no-preference", "reduce"):
                    browser = getattr(pw, engine).launch()
                    ctx = browser.new_context(bypass_csp=True, reduced_motion=motion, color_scheme="dark", **opts)
                    page = ctx.new_page()
                    errors = []
                    page.on("console", lambda m, errors=errors: m.type == "error" and errors.append(m.text[:200]))
                    page.on("pageerror", lambda e, errors=errors: errors.append("pageerror " + str(e)[:200]))
                    r = report.setdefault(name + "/" + motion, {})
                    page.goto(st.url + "#/" + STORE + "/" + MAIN)
                    wait_turns(page)
                    page.wait_for_timeout(600)
                    tag = name + "-" + motion
                    page.screenshot(path=os.path.join(args.out, tag + "-main-end.png"))
                    if motion == "reduce":
                        r["animations_fresh"] = page.evaluate("() => document.getAnimations().map(a => a.animationName || a.transitionProperty || a.constructor.name).slice(0, 20)")
                        page.locator(".zr-input").fill("[plain] hello")
                        page.locator(".zr-send").click(timeout=5000)
                        page.wait_for_timeout(250)
                        r["animations_after_send"] = page.evaluate("() => document.getAnimations().map(a => ({ name: a.animationName || a.transitionProperty || '', el: String(a.effect && a.effect.target && a.effect.target.className).split(' ')[0], dur: a.effect && a.effect.getTiming().duration })).slice(0, 20)")
                        browser.close()
                        continue
                    r["targets"] = page.evaluate(TARGETS)
                    r["overflow_main"] = page.evaluate(OVERFLOW)
                    r["glyphs"] = page.evaluate(GLYPHS)
                    r["live"] = page.evaluate(LIVE)
                    r["axe_main"] = axe(page, axe_js)
                    page.evaluate("() => { const s = document.querySelector('[data-zr-scroll]'); s.scrollTop = 0; }")
                    page.wait_for_timeout(800)
                    page.screenshot(path=os.path.join(args.out, tag + "-main-top.png"))
                    r["tab"] = tab_order(page, 30)
                    page.goto(st.url + "#/" + STORE + "/" + LANE)
                    wait_turns(page, 1)
                    page.wait_for_timeout(400)
                    d = page.locator(".nodi-turn-delta").first
                    if d.count():
                        d.scroll_into_view_if_needed()
                        d.click()
                        page.wait_for_timeout(200)
                        page.locator(".nodi-delta").first.scroll_into_view_if_needed()
                        page.screenshot(path=os.path.join(args.out, tag + "-lane-deltas.png"))
                        r["overflow_deltas"] = page.evaluate(OVERFLOW)
                        rows = page.locator(".nodi-delta-row")
                        if rows.count():
                            rows.nth(1).click()
                            page.wait_for_timeout(150)
                            page.screenshot(path=os.path.join(args.out, tag + "-lane-delta-open.png"))
                        r["axe_lane"] = axe(page, axe_js)
                    page.evaluate(SPACING)
                    page.wait_for_timeout(200)
                    r["text_spacing_clipped"] = page.evaluate(CLIPPED)
                    r["overflow_spacing"] = page.evaluate(OVERFLOW)
                    page.screenshot(path=os.path.join(args.out, tag + "-lane-spacing.png"))
                    page.goto(st.url + "#/" + STORE + "/" + MAIN)
                    wait_turns(page)
                    page.wait_for_timeout(400)
                    page.locator(".zr-input").fill("run the [tool] check")
                    page.locator(".zr-send").click(timeout=5000)
                    page.wait_for_timeout(120)
                    r["live_running"] = page.evaluate(LIVE)
                    page.screenshot(path=os.path.join(args.out, tag + "-running.png"))
                    page.wait_for_timeout(3000)
                    page.screenshot(path=os.path.join(args.out, tag + "-after-run.png"))
                    r["errors"] = errors[:20]
                    browser.close()
    finally:
        st.stop()
    with open(os.path.join(args.out, "report-" + args.profiles.replace(",", "+") + ".json"), "w") as fh:
        json.dump(report, fh, indent=1)
    print(os.path.join(args.out, "report.json"))


if __name__ == "__main__":
    main()
