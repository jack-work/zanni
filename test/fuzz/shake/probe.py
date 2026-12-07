#!/usr/bin/env python3
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from playwright.sync_api import sync_playwright
from stack import MAIN, STORE, Stack

SMALL = """() => [...document.querySelectorAll('.fw-pane-inner button, .fw-pane-inner a, .fw-pane-inner summary')].map(e => { const r = e.getBoundingClientRect(); return { cls: String(e.className), name: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; }).filter(o => o.w && o.h && (o.h < 44 || o.w < 44))"""

CONTRAST = """() => {
  const lum = (c) => { const m = c.match(/[\\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const probe = document.createElement('span'); document.body.appendChild(probe);
  const resolve = (v) => { probe.style.color = v; return getComputedStyle(probe).color; };
  const ground = resolve('var(--z-ground)');
  const out = {};
  for (const v of ['--z-ink', '--z-muted', '--z-ok', '--z-fail', '--z-warn', '--z-accent', '--accent-ink', '--z-line']) out[v] = { color: resolve('var(' + v + ')'), ratio: Math.round(ratio(resolve('var(' + v + ')'), ground) * 100) / 100 };
  out.ground = ground;
  probe.remove();
  return out;
}"""


def main():
    bundle, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    rep = {}
    st = Stack(bundle, step=15, door_flags=("--history", 600, "--page", 24000), store=STORE)
    try:
        with sync_playwright() as pw:
            for engine, opts in (("chromium", dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)), ("chromium-light", dict(viewport={"width": 390, "height": 844}, color_scheme="light"))):
                b = pw.chromium.launch()
                ctx = b.new_context(**opts)
                pg = ctx.new_page()
                pg.goto(st.url + "#/" + STORE + "/" + MAIN)
                pg.wait_for_function("() => document.querySelectorAll('.nodi-turn').length >= 3", timeout=30000)
                pg.wait_for_timeout(800)
                r = rep.setdefault(engine, {})
                r["contrast"] = pg.evaluate(CONTRAST)
                if engine != "chromium":
                    continue
                r["small"] = pg.evaluate(SMALL)
                sc = "document.querySelector('[data-zr-scroll]')"
                last = pg.evaluate("() => Math.max(...[...document.querySelectorAll('.nodi-turn')].map(t => +t.dataset.turn))")
                tool = pg.evaluate("""() => { const d = [...document.querySelectorAll('.nodi-turn details.nodi-tool, .nodi-turn details.zr-work, .nodi-turn details.nodi-thinking')].pop(); if (!d) return null; const t = d.closest('.nodi-turn').dataset.turn; d.open = false; return { turn: t, cls: d.className }; }""")
                r["folded"] = tool
                pg.wait_for_timeout(200)
                for _ in range(40):
                    pg.mouse.move(195, 400)
                    pg.mouse.wheel(0, -3000)
                    pg.wait_for_timeout(60)
                pg.wait_for_timeout(1500)
                r["after_far_scroll_held"] = pg.evaluate("() => document.querySelectorAll('.nodi-turn').length")
                r["after_far_scroll_has_folded"] = pg.evaluate("(t) => !!document.querySelector('.nodi-turn[data-turn=\"' + t + '\"]')", tool["turn"] if tool else "0")
                r["latest_visible"] = pg.locator(".zr-latest").count()
                r["latest_text"] = pg.locator(".zr-latest").first.text_content() if r["latest_visible"] else None
                pg.screenshot(path=os.path.join(out, "far-up.png"))
                if r["latest_visible"]:
                    pg.locator(".zr-latest").first.click()
                    pg.wait_for_timeout(1500)
                if tool:
                    r["fold_open_after_return"] = pg.evaluate("(t) => { const d = [...document.querySelectorAll('.nodi-turn[data-turn=\"' + t + '\"] details')]; return d.map(x => x.className.split(' ')[0] + ':' + x.open); }", tool["turn"])
                r["at_end_px"] = pg.evaluate("() => { const s = " + sc + "; return Math.round(s.scrollHeight - s.clientHeight - s.scrollTop); }")
                pg.screenshot(path=os.path.join(out, "after-latest.png"))
                retr = pg.locator("[data-action=retranscribe]").last
                retr.scroll_into_view_if_needed()
                retr.click()
                pg.wait_for_timeout(1500)
                r["retranscribe_typed_note"] = pg.evaluate("() => [...document.querySelectorAll('.fw-inline-note, .fw-inline-heard')].map(e => e.textContent.slice(0, 120))")
                pg.screenshot(path=os.path.join(out, "retranscribe.png"))
                pg.goto(st.url + "#/" + STORE + "/" + MAIN + ":40")
                pg.wait_for_timeout(4000)
                r["seek_40"] = pg.evaluate("() => { const t = document.querySelector('.nodi-turn[data-turn=\"40\"]'); if (!t) return null; const s = " + sc + ".getBoundingClientRect(); const b = t.getBoundingClientRect(); return { top: Math.round(b.top - s.top), flash: t.hasAttribute('data-flash') }; }")
                pg.screenshot(path=os.path.join(out, "seek-40.png"))
                b.close()
    finally:
        st.stop()
    json.dump(rep, open(os.path.join(out, "probe.json"), "w"), indent=1)
    print(json.dumps(rep, indent=1))


if __name__ == "__main__":
    main()
