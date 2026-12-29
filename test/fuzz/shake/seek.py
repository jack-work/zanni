#!/usr/bin/env python3
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from playwright.sync_api import sync_playwright
from stack import MAIN, STORE, Stack

LOOK = """(t) => { const el = document.querySelector('.nodi-turn[data-turn="' + t + '"]'); const s = document.querySelector('[data-zr-scroll]'); const all = [...document.querySelectorAll('.nodi-turn')].map(e => +e.dataset.turn); const out = { held: all.length, lo: Math.min(...all), hi: Math.max(...all), fromEnd: Math.round(s.scrollHeight - s.clientHeight - s.scrollTop), note: [...document.querySelectorAll('.fw-note')].map(e => e.textContent).join(' | ') }; if (el) { out.top = Math.round(el.getBoundingClientRect().top - s.getBoundingClientRect().top); out.flash = el.hasAttribute('data-flash'); } return out; }"""


def main():
    bundle, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    rep = {}
    st = Stack(bundle, step=15, endpoint_flags=("--history", 600, "--page", 24000), store=STORE)
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            for turn in (590, 500, 300, 40):
                for how in ("cold", "hash"):
                    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
                    pg = ctx.new_page()
                    if how == "cold":
                        pg.goto(st.url + "#/" + STORE + "/" + MAIN + ":" + str(turn))
                    else:
                        pg.goto(st.url + "#/" + STORE + "/" + MAIN)
                        pg.wait_for_function("() => document.querySelectorAll('.nodi-turn').length >= 3", timeout=30000)
                        pg.wait_for_timeout(500)
                        pg.evaluate("(h) => { location.hash = h; }", "#/" + STORE + "/" + MAIN + ":" + str(turn))
                    series = []
                    for i in range(60 if turn == 40 else 16):
                        pg.wait_for_timeout(500)
                        series.append(pg.evaluate(LOOK, turn))
                    pg.screenshot(path=os.path.join(out, "seek-%d-%s.png" % (turn, how)))
                    rep["%d/%s" % (turn, how)] = {"first": series[0], "at2s": series[3], "last": series[-1]}
                    print(turn, how, json.dumps(rep["%d/%s" % (turn, how)]), flush=True)
                    ctx.close()
            b.close()
    finally:
        st.stop()
    json.dump(rep, open(os.path.join(out, "seek.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
