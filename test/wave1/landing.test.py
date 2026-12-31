"""The root opens a fresh figaro made with the landing outfit, with the pit half open on the tree."""
import re

from kit import Endpoint, Report, bundle_arg, until

from playwright.sync_api import sync_playwright


def main():
    bundle = bundle_arg()
    rep = Report("wave1 landing")
    endpoint = Endpoint(bundle, 15)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for width, height in ((1280, 800), (390, 844)):
                pg = browser.new_page(viewport={"width": width, "height": height})
                frames = []
                pg.on("websocket", lambda ws: ws.on("framesent", lambda f: frames.append(f if isinstance(f, str) else f.get("payload", ""))))

                def lands():
                    pg.goto(endpoint.url)
                    until(pg, "/^#\\/gluck\\/[0-9a-f]{32}$/.test(location.hash)", 10000)
                    beside = width >= 900
                    pg.wait_for_selector(".fw-beside .fw-days" if beside else ".zr-pit[data-snap='half'] .zr-tree-row", timeout=10000)
                    made = [f for f in frames if "figaro.create" in f]
                    rep.check(len(made) == 1 and '"outfits":["landing"]' in made[0].replace(" ", ""), "%dpx: one figaro.create with the landing outfit: %s" % (width, made))
                    rep.check(not any("figaro.fork" in f for f in frames), "%dpx: nothing was forked" % width)
                    rep.check(pg.locator(".zr-pit .fw-days").count() == 0, "%dpx: the pit shows the tree, not the chats" % width)
                    if beside:
                        rep.check(pg.locator(".zr-pit[role=dialog]").count() == 0, "%dpx: the list stands beside it, so nothing opens over the new chat" % width)

                rep.run("%dpx: the bare root lands on a fresh figaro with the tree" % width, lands)

                def types():
                    kills = len([f for f in frames if "figaro.kill" in f])
                    pg.keyboard.type("Xhello")
                    rep.check(pg.locator("[data-testid='composer-input']").input_value() == "Xhello", "%dpx: the first keys after landing go to the composer" % width)
                    rep.check(len([f for f in frames if "figaro.kill" in f]) == kills, "%dpx: and kill nothing" % width)
                    pg.locator("[data-testid='composer-input']").fill("")

                rep.run("%dpx: landing leaves focus on the composer" % width, types)

                def stays():
                    before = len([f for f in frames if "figaro.create" in f])
                    pg.goto(endpoint.url + "#/")
                    pg.reload()
                    pg.wait_for_selector(".fw-beside" if width >= 900 else ".zr-pit-knob", timeout=10000)
                    rep.check(re.search(r"#/$", pg.url) is not None, "%dpx: an explicit #/ stays the list: %s" % (width, pg.url))
                    rep.check(len([f for f in frames if "figaro.create" in f]) == before, "%dpx: and creates nothing" % width)

                rep.run("%dpx: #/ is still the list" % width, stays)
                pg.close()
            browser.close()
    finally:
        endpoint.stop()
    rep.finish()


main()
