#!/usr/bin/env python3
import json
import os
import statistics
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from playwright.sync_api import sync_playwright
from stack import MAIN, STORE, Stack


def run(bundle, figaros, rounds=3):
    out = {"open_ms": [], "rows_open": [], "find_ms": [], "rows_find": []}
    st = Stack(bundle, step=15, endpoint_flags=("--history", 20, "--figaros", figaros), store=STORE)
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            for _ in range(rounds):
                pg = b.new_context(viewport={"width": 1280, "height": 800}).new_page()
                pg.goto(st.url + "#/" + STORE + "/" + MAIN)
                pg.wait_for_function("() => document.querySelectorAll('.nodi-turn').length >= 3", timeout=30000)
                pg.locator(".zr-pit-knob").click()
                pg.wait_for_timeout(500)
                t = time.time()
                pg.locator(".fw-pit [data-action='tree']").click()
                pg.wait_for_function("() => document.querySelectorAll('.zr-tree-row').length > 0", timeout=60000)
                pg.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
                out["open_ms"].append(round((time.time() - t) * 1000))
                out["rows_open"].append(pg.evaluate("() => document.querySelectorAll('.zr-tree-row').length"))
                pg.locator(".zr-tree").focus()
                pg.keyboard.press("/")
                pg.wait_for_selector(".zr-tree-find input")
                t = time.time()
                pg.keyboard.type("c")
                pg.wait_for_function("() => /\\/\\d+$/.test(document.querySelector('.zr-tree-find .zr-tree-tally')?.textContent || '')", timeout=60000)
                pg.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
                out["find_ms"].append(round((time.time() - t) * 1000))
                out["rows_find"].append(pg.evaluate("() => document.querySelectorAll('.zr-tree-row').length"))
                pg.context.close()
            b.close()
    finally:
        st.stop()
    out["open_p50"] = statistics.median(out["open_ms"])
    out["find_p50"] = statistics.median(out["find_ms"])
    return out


if __name__ == "__main__":
    print(json.dumps(run(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 1500)))
