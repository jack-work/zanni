"""ordine in a real browser: a stale poll keeps the chart, targets at 320
wide reach 24px, and pan stays bounded."""
import os
import sys

from playwright.sync_api import sync_playwright

PAGE = "file://" + os.path.abspath(sys.argv[1])

CAMERA = "(() => { const s = document.querySelector('.ordine-scene').style.transform; const m = /translate\\(([-\\d.]+)px,\\s*([-\\d.]+)px\\) scale\\(([\\d.]+)\\)/.exec(s); return { x: +m[1], y: +m[2], zoom: +m[3] }; })()"
SEEN = "(() => { const v = document.querySelector('.ordine-viewport').getBoundingClientRect(); return [...document.querySelectorAll('.ordine-node')].some(n => { const r = n.getBoundingClientRect(); return r.right > v.left && r.left < v.right && r.bottom > v.top && r.top < v.bottom; }); })()"


def open_map(pg, width):
    pg.set_viewport_size({"width": width, "height": 700})
    pg.goto(PAGE)
    pg.wait_for_selector(".ordine-shell:not([hidden])")
    pg.get_by_role("button", name="Command map").click()
    pg.wait_for_timeout(150)


def camera(pg):
    return pg.evaluate(CAMERA)


with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox"])
    pg = b.new_page()

    open_map(pg, 1280)
    pg.evaluate("order.update({ status: 'stale' })")
    assert pg.evaluate("!document.querySelector('.ordine-shell').hidden"), "a stale update keeps the chart"
    assert pg.evaluate("document.querySelector('.ordine-status').textContent").startswith("Out of date"), "a stale update says so"
    assert pg.evaluate("document.querySelector('.ordine-live').dataset.state") == "stale"
    pg.evaluate("order.update({ status: 'current', model: sample })")
    assert pg.evaluate("document.querySelector('.ordine-live').dataset.state") == "live"
    pg.evaluate("order.update({ status: 'unavailable' })")
    assert pg.evaluate("document.querySelector('.ordine-shell').hidden"), "unavailable still clears"

    open_map(pg, 320)
    assert camera(pg)["zoom"] < 0.6, camera(pg)
    folds = pg.evaluate("[...document.querySelectorAll('.ordine-fold')].map(n => n.getBoundingClientRect().height)")
    assert folds and min(folds) >= 24, folds
    pg.locator(".ordine-pick").nth(1).click()
    link = pg.evaluate("(() => { const n = document.querySelector('.ordine-details .ordine-link'); return n && n.getBoundingClientRect().height; })()")
    assert link is not None and link >= 24, link

    open_map(pg, 1280)
    box = pg.locator(".ordine-viewport").bounding_box()
    pg.mouse.move(box["x"] + 20, box["y"] + box["height"] - 20)
    pg.mouse.down()
    pg.mouse.move(box["x"] + 5020, box["y"] + 5000, steps=8)
    pg.mouse.up()
    assert pg.evaluate(SEEN), "a long drag keeps part of the chart in view"
    pg.get_by_role("button", name="Fit").click()

    b.close()

print("ordine view: stale keeps the chart, 24px targets at 320, bounded pan")
