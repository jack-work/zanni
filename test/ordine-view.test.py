"""ordine in a real browser: a stale poll keeps the chart, targets at 320
wide reach 24px, pan stays bounded, and a keyboard reveal neither latches
auto-fit nor pulls a zoomed chart back on new data."""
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

    open_map(pg, 320)
    pg.locator(".ordine-find input").focus()
    for _ in range(9):
        pg.keyboard.press("Tab")
    focus = pg.evaluate("(() => { const a = document.activeElement, v = document.querySelector('.ordine-viewport').getBoundingClientRect(), r = a.getBoundingClientRect(); return { node: !!a.closest('.ordine-node'), inside: r.left >= v.left && r.right <= v.right && r.top >= v.top && r.bottom <= v.bottom }; })()")
    assert focus["node"] and focus["inside"], focus
    before = camera(pg)["zoom"]
    pg.set_viewport_size({"width": 1280, "height": 700})
    pg.wait_for_timeout(200)
    assert camera(pg)["zoom"] > before, "a keyboard reveal does not stop auto-fit"
    assert pg.evaluate("(() => { const a = document.activeElement, v = document.querySelector('.ordine-viewport').getBoundingClientRect(), r = a.getBoundingClientRect(); return r.right > v.left && r.left < v.right; })()"), "the focused card stays in view through a fit"

    open_map(pg, 1280)
    pg.locator(".ordine-find input").focus()
    pg.keyboard.press("Tab")
    pg.keyboard.press("Tab")
    while not pg.evaluate("!!document.activeElement.closest('.ordine-node')"):
        pg.keyboard.press("Tab")
    vp = pg.locator(".ordine-viewport").bounding_box()
    pg.mouse.move(vp["x"] + vp["width"] - 10, vp["y"] + vp["height"] - 10)
    pg.keyboard.down("Control")
    pg.mouse.wheel(0, -600)
    pg.keyboard.up("Control")
    pg.wait_for_timeout(100)
    zoomed = camera(pg)
    pg.evaluate("order.update({ status: 'current', model: { ...sample, roles: sample.roles.map(r => r.id === 'audit' ? { ...r, summary: 'Changed' } : r) } })")
    pg.wait_for_timeout(100)
    assert camera(pg) == zoomed, (camera(pg), zoomed)

    b.close()

print("ordine view: stale keeps the chart, 24px targets at 320, bounded pan, keyboard reveal without latching or pulling back")
