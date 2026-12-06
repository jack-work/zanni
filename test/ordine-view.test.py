"""ordine in a real browser: a stale poll keeps the chart."""
import os
import sys

from playwright.sync_api import sync_playwright

PAGE = "file://" + os.path.abspath(sys.argv[1])


def open_map(pg, width):
    pg.set_viewport_size({"width": width, "height": 700})
    pg.goto(PAGE)
    pg.wait_for_selector(".ordine-shell:not([hidden])")
    pg.get_by_role("button", name="Command map").click()
    pg.wait_for_timeout(150)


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

    b.close()

print("ordine view: stale keeps the chart")
