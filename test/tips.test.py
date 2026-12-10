import os
import sys

from playwright.sync_api import sync_playwright

page_url = "file://" + os.path.abspath(sys.argv[1])
shots = os.environ.get("TIPS_SHOTS")


def shot(page, name):
    if shots:
        page.wait_for_timeout(250)
        page.screenshot(path=os.path.join(shots, name + ".png"))


with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 1000, "height": 640}, color_scheme="light")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(page_url)
    tip = page.locator(".z2-tip")

    page.hover("#term")
    tip.wait_for(state="visible")
    assert tip.evaluate("e => getComputedStyle(e).position") == "fixed", "tips.css styles the tip"
    assert tip.get_attribute("data-locked") == "false", "a fresh tip is not locked"
    assert page.get_attribute("#term", "aria-describedby") == tip.get_attribute("id")
    shot(page, "1-hover")

    page.wait_for_function("document.querySelector('.z2-tip').dataset.locked === 'true'", timeout=3000)
    assert "LOCKED" in tip.locator(".z2-tip-badge").inner_text(), "resting locks the tip"
    box = tip.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] - 6, steps=6)
    page.wait_for_timeout(500)
    assert tip.count() == 1, "a locked tip survives the pointer crossing into it"
    shot(page, "2-locked")

    page.keyboard.press("Escape")
    assert tip.count() == 0, "Esc closes it"

    page.mouse.move(5, 600)
    page.click("#term")
    tip.wait_for(state="visible")
    assert tip.evaluate("e => e.classList.contains('z2-pinned')"), "a click on a term pins its tip"
    page.mouse.click(900, 600)
    page.wait_for_timeout(500)
    assert tip.count() == 1, "a pinned tip outlives a click elsewhere"
    shot(page, "3-pinned")
    page.keyboard.press("Escape")
    assert tip.count() == 0

    page.hover("#tmpl")
    tip.wait_for(state="visible")
    assert tip.locator(".z2-tip-title").inner_text() == "Template"
    assert "Cloned from a <template>." in tip.inner_text(), "data-tip clones its template"
    page.keyboard.press("Escape")

    page.hover("#bound")
    tip.wait_for(state="visible")
    assert tip.locator(".z2-tip-title").inner_text() == "Bound", "tips.bind supplies content"
    page.keyboard.press("Escape")

    page.click("#open")
    tip.wait_for(state="visible")
    assert tip.locator(".z2-tip-kv dt").all_text_contents() == ["depth", "pinned"], "openAt renders key/value rows"
    assert "PINNED" in tip.locator(".z2-tip-badge").inner_text()
    shot(page, "4-openAt")
    tip.locator(".z2-tip-actions button").click()
    assert tip.count() == 0, "an action closes the tip"

    page.uncheck("#enabled")
    page.mouse.move(5, 600)
    page.hover("#term")
    page.wait_for_timeout(400)
    assert tip.count() == 0, "setEnabled(false) stops hover tips"
    page.check("#enabled")

    page.locator("link[href$='tips.css']").evaluate("e => e.remove()")
    page.mouse.move(5, 600)
    page.hover("#act")
    tip.wait_for(state="attached")
    assert tip.evaluate("e => getComputedStyle(e).position") == "static", "negative control: the placement is tips.css's"

    assert not errors, errors
    browser.close()

print("tips: ok")
