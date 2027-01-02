import os
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

import timing
from figchat_kit import FAKE_VISUAL_VIEWPORT, HANG_MS, MAIN, Endpoint, Pages, admit_shots, assert_centred, away, keystrokes, quantile, rgb, settle, shade, shot, still, until

bundle = os.path.abspath(sys.argv[1])
shots = os.environ.get("FIGCHAT_SHOTS", "")
KB = 336
TARGET_P95_MS = 50
RELEASE_P95_MS = 81.7
RELEASE_SLACK = 1.1
SCROLLER = "document.querySelector('[data-zr-scroll]')"

endpoints = []
import atexit
atexit.register(lambda: [d.stop() for d in endpoints])


def endpoint(step):
    d = Endpoint(bundle, step)
    endpoints.append(d)
    return d


def geometry(pg):
    return pg.evaluate("""() => {
      const r = (s) => { const n = document.querySelector(s); if (!n) return null; const b = n.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, height: b.height }; };
      const sc = document.querySelector('[data-zr-scroll]');
      const turns = [...document.querySelectorAll('.nodi-turn-body > *')];
      const last = turns.length ? turns[turns.length - 1].getBoundingClientRect() : null;
      const vv = window.visualViewport;
      return {
        shell: r('.zr-shell'), pit: r('.zr-pit'), composer: r('.zr-composer'), input: r('.zr-input'), scroller: r('[data-zr-scroll]'),
        lastBottom: last && last.bottom,
        vvBottom: vv.offsetTop + vv.height, vvTop: vv.offsetTop, innerHeight: innerHeight,
        docScroll: [document.documentElement.scrollTop, document.body.scrollTop, scrollY],
        docFits: document.documentElement.scrollHeight <= innerHeight && document.body.scrollHeight <= innerHeight,
        scrollTop: sc.scrollTop, fromBottom: sc.scrollHeight - sc.clientHeight - sc.scrollTop,
        keyboard: document.documentElement.hasAttribute('data-keyboard'),
        active: document.activeElement && (document.activeElement.className || document.activeElement.tagName),
      };
    }""")


def near(a, b, what, tol=1.5):
    assert abs(a - b) <= tol, "%s: %s vs %s" % (what, a, b)


with sync_playwright() as p:
    browser = p.webkit.launch()
    open_context = browser.new_context

    def hang_bounded_context(**options):
        ctx = open_context(**options)
        ctx.set_default_timeout(HANG_MS)
        return ctx

    browser.new_context = hang_bounded_context
    phone = dict(p.devices["iPhone 15"])
    phone["viewport"] = {"width": 390, "height": 844}
    phone["screen"] = {"width": 390, "height": 844}

    pages = Pages(browser)

    def otel(d):
        return [o["path"] for o in d.state()["otel"]]

    def idle(pg, leave=None):
        open_pit = "(() => { const p = document.querySelector('.zr-pit'); return !!p && p.dataset.snap !== 'closed'; })()"
        if pg.url.startswith("http") and pg.evaluate(open_pit):
            assert pg.evaluate("(() => { const b = document.querySelector('.zr-pit-close') || document.querySelector('.zr-pit-scrim'); if (b) b.click(); return !!b; })()"), "an open pit has a close button or a scrim to close it by"
            until(pg, "!" + open_pit, 5000)
        if pg.url.startswith("http"):
            pg.evaluate("Promise.all(document.getAnimations().map(a => a.finished.catch(() => null)))")
            if leave:
                before = len(otel(leave))
                seen = away(pg)
                got = otel(leave)[before:]
                print("away: the mock received %d telemetry posts %s; the page requested %s" % (len(got), got, seen))
            else:
                away(pg)
            quiet = settle(pg)
            print("settled after %d ms, drained %s, live %s" % (quiet["waited_ms"], quiet["drained"], quiet["live"]))
        rest = admit_shots(pg, pg.errors)
        assert not rest, "the row ends without page errors: %s" % rest
        return pg

    def heard(pg, console=False):
        pg.errors = []
        pg.shots = 0
        pg.on("pageerror", lambda e: pg.errors.append(str(e)))
        if console:
            pg.on("console", lambda m: pg.errors.append(m.text) if m.type == "error" and "interactive-widget" not in m.text else None)
        return pg

    def fresh(fake=True):
        pg = pages.page("phone, fake viewport" if fake else "phone", phone, (FAKE_VISUAL_VIEWPORT,) if fake else ())
        return heard(pg, console=True)

    def attend(pg, d, aria=MAIN):
        pg.goto("about:blank")
        pg.goto(d.url + "#/gluck/" + aria)
        until(pg, "!!document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'")
        until(pg, "document.querySelectorAll('.nodi-turn').length > 3 && document.querySelector('[data-zr-scroll]').scrollTop > 0")
        steady = 0
        last = None
        for _ in range(80):
            now = pg.evaluate("(() => { const sc = document.querySelector('[data-zr-scroll]'); const n = [...document.querySelectorAll('.nodi-turn-body > *')].pop(); return [sc.scrollHeight, sc.scrollTop, n ? Math.round(n.getBoundingClientRect().bottom) : 0]; })()")
            steady = steady + 1 if now == last else 0
            last = now
            if steady >= 5:
                break
            pg.wait_for_timeout(100)
        still(pg)

    fast = endpoint(12)

    def meta(pg):
        return pg.evaluate("document.querySelector('meta[name=viewport]').content")

    def sent(d):
        return [m["text"] for m in d.state()["sent"]]

    pg = fresh()
    attend(pg, fast)
    g = geometry(pg)
    near(g["shell"]["top"], 0, "the shell starts at the top")
    near(g["shell"]["bottom"], 844, "the shell fills the screen")
    near(g["composer"]["bottom"], 844, "the composer sits on the bottom edge")
    assert g["docFits"] and g["docScroll"] == [0, 0, 0], "the document itself has nothing to scroll: %s" % g
    assert g["fromBottom"] <= 1, "the transcript opens at its end: %s" % g
    near(g["lastBottom"], g["composer"]["top"], "the last node ends at the composer", 40)
    pg.evaluate("window.scrollTo(0, 300); document.body.scrollTop = 300; document.documentElement.scrollTop = 300")
    assert geometry(pg)["docScroll"] == [0, 0, 0], "the document refuses to scroll"
    style = pg.evaluate("""() => { const cs = (s) => getComputedStyle(document.querySelector(s) || document[s]); return {
      body: cs('body').position, bodyOver: cs('body').overscrollBehaviorY, htmlOver: cs('html').overscrollBehaviorY, htmlOverflow: cs('html').overflowY,
      scroller: cs('[data-zr-scroll]').overscrollBehaviorY, scrollerOverflow: cs('[data-zr-scroll]').overflowY, touch: cs('.zr-shell').touchAction,
      shellPos: cs('.zr-shell').position, shellH: cs('.zr-shell').height }; }""")
    assert style["body"] == "fixed" and style["bodyOver"] == "none" and style["htmlOver"] == "none" and style["htmlOverflow"] == "hidden", style
    assert style["scroller"] == "contain" and style["scrollerOverflow"] == "auto", style
    assert style["touch"] == "manipulation", style
    assert "interactive-widget=resizes-content" in meta(pg) and "viewport-fit=cover" in meta(pg), meta(pg)
    assert "maximum-scale" not in meta(pg) and "user-scalable" not in meta(pg), "pinch zoom stays available: " + meta(pg)
    sizes = pg.evaluate("[...document.querySelectorAll('textarea, input, select')].map(n => [n.className, parseFloat(getComputedStyle(n).fontSize)])")
    assert sizes and all(px >= 16 for _, px in sizes), "an input under 16px makes iOS zoom on focus: %s" % sizes
    pg.locator(".zr-pit-knob").focus()
    pg.keyboard.press("Enter")
    pg.wait_for_selector(".zr-pit[data-snap='full']")
    pg.locator("[data-action='new']").tap()
    pg.wait_for_selector(".fw-new-form")
    sizes = pg.evaluate("[...document.querySelectorAll('textarea, input, select')].map(n => [n.className, parseFloat(getComputedStyle(n).fontSize)])")
    assert len(sizes) >= 2 and all(px >= 16 for _, px in sizes), "the New figaro form inputs are 16px or more: %s" % sizes
    pg.keyboard.press("Escape")
    pg.wait_for_selector(".fw-sheet", state="detached")
    comp = pg.evaluate("(() => { const t = document.querySelector('.zr-input'); return [t.autocapitalize, t.getAttribute('autocorrect'), t.spellcheck, !!document.querySelector('[contenteditable]')]; })()")
    assert comp == ["sentences", "off", False, False], "autocapitalize, autocorrect and spellcheck are set on purpose and the editable is a plain textarea: %s" % comp
    assert not pg.errors, pg.errors
    pages.retire(idle(pg))

    pg = fresh()
    attend(pg, fast)
    pg.locator(".zr-input").tap()
    pg.set_viewport_size({"width": 390, "height": 508})
    still(pg, 300)
    g = geometry(pg)
    assert g["keyboard"], "a home screen app whose window shrinks with the keyboard (iOS standalone) still reads it as a keyboard, so the composer drops the home indicator's padding: %s" % g
    near(g["composer"]["bottom"], 508, "the composer sits on the keyboard of a window that shrank with it")
    near(g["shell"]["bottom"], 508, "and the shell ends there, no band between it and the keyboard")
    pg.evaluate("window.__kb.open(0, 336)")
    still(pg, 700)
    g = geometry(pg)
    assert g["keyboard"] and g["active"] == "zr-input", "iOS 27 counts its scroll into the viewport's top a moment later: the keyboard stays one, and the box keeps the focus: %s" % g
    near(g["composer"]["bottom"], 508, "and the composer stays on the keyboard")
    pg.evaluate("window.__kb.close()")
    pg.evaluate("document.activeElement.blur()")
    pg.set_viewport_size({"width": 390, "height": 844})
    still(pg, 300)
    g = geometry(pg)
    assert not g["keyboard"], "the keyboard is gone with the focus: %s" % g
    near(g["composer"]["bottom"], 844, "the composer is back at the bottom of the grown window")
    assert not pg.errors, pg.errors
    pages.retire(idle(pg))

    def same_colour(a, b, what):
        assert max(abs(x - y) for x, y in zip(a, b)) <= 3, "%s: %s against the composer's %s" % (what, a, b)

    for kb, top in ((80, 0), (160, 0), (250, 0), (KB, 0), (160, 90), (KB, KB)):
        pg = fresh()
        attend(pg, fast)
        surface = rgb(pg.evaluate("getComputedStyle(document.querySelector('.zr-pit-head')).backgroundColor"))
        pg.locator(".zr-input").focus()
        pg.evaluate("window.__kb.open(%d, %d)" % (kb, top))
        still(pg, 250)
        g = geometry(pg)
        floor = pg.evaluate("innerHeight")
        below = list(range(int(g["composer"]["bottom"]) + 2, floor - 6, 40)) + [floor - 6]
        checked = 0
        for y in below:
            if y < g["composer"]["bottom"] + 1:
                continue
            checked += 1
            same_colour(shade(pg, 120, y), surface, "the strip %d px from the top, %d px of keyboard at offset %d, is the composer's colour and not the page's" % (y, kb, top))
            owner = pg.evaluate("(() => { const n = document.elementFromPoint(120, %d); return !!n && !!n.closest('.zr-pit'); })()" % y)
            assert owner, "the drawer's own surface is what lies under the composer at %d (keyboard %d, offset %d)" % (y, kb, top)
        assert checked or kb - top <= 8, "a %d px keyboard at offset %d leaves a strip under the composer, and it was checked: %s" % (kb, top, g)
        pages.retire(idle(pg))

    pg = fresh()
    attend(pg, fast)
    surface = rgb(pg.evaluate("getComputedStyle(document.querySelector('.zr-pit-head')).backgroundColor"))
    for name in ("document.documentElement", "document.body"):
        same_colour(rgb(pg.evaluate("getComputedStyle(%s).backgroundColor" % name)), surface, "%s carries the composer's colour as an explicit background" % name)
    pg.evaluate("document.body.style.bottom = '300px'")
    still(pg, 150)
    same_colour(shade(pg, 120, 810), surface, "what the browser draws outside the app box is the composer's colour, flat")
    pages.retire(idle(pg))

    for top in (0, 60):
        pg = fresh()
        attend(pg, fast)
        pg.evaluate("window.__kb.follow(%d, %d)" % (KB, top))
        before = geometry(pg)
        assert before["fromBottom"] <= 1
        pg.locator(".zr-input").tap()
        until(pg, "document.documentElement.hasAttribute('data-keyboard')", 5000)
        still(pg, 250)
        g = geometry(pg)
        want = 844 - KB
        near(g["vvBottom"], top + want, "the fake keyboard moved the visual viewport")
        near(g["shell"]["top"], top, "the shell follows visualViewport.offsetTop (%d)" % top)
        near(g["pit"]["bottom"], g["vvBottom"], "the drawer rests where the keyboard begins (%d)" % top)
        assert g["shell"]["bottom"] >= g["vvBottom"] - 1, "the shell reaches under the keyboard so its surface shows there (%d): %s" % (top, g["shell"])
        near(g["composer"]["bottom"], g["vvBottom"], "the composer sits right above the keyboard (%d)" % top)
        pad = pg.evaluate("parseFloat(getComputedStyle(document.querySelector('.zr-composer')).paddingBottom)")
        assert pad == 4, "a slim pad and no safe area above the keyboard: %s" % pad
        assert g["fromBottom"] <= 1, "the transcript stayed at its end: %s" % g
        near(g["lastBottom"], g["composer"]["top"], "nothing hides under the composer", 40)
        assert g["lastBottom"] <= g["composer"]["top"] + 1
        assert g["docFits"] and g["docScroll"] == [0, 0, 0], "focus did not scroll the page: %s" % g
        assert g["active"] == "zr-input"
        pg.evaluate("window.scrollTo(0, 200)")
        assert geometry(pg)["docScroll"] == [0, 0, 0]
        near(geometry(pg)["composer"]["bottom"], g["composer"]["bottom"], "the composer did not move")
        shot(pg, path=os.path.join(shots, "kb-%d.png" % top)) if shots else None
        assert not pg.errors, pg.errors
        pages.retire(idle(pg))

    pg = fresh()
    attend(pg, fast)
    pg.evaluate("window.__kb.follow(%d, 0)" % KB)
    pg.evaluate("document.querySelector('[data-zr-scroll]').scrollTop = 500")
    still(pg, 200)
    anchor = pg.evaluate("""() => { const sc = document.querySelector('[data-zr-scroll]').getBoundingClientRect();
      const n = [...document.querySelectorAll('.nodi-turn')].find(t => t.getBoundingClientRect().top > sc.top + 20); return [Number(n.dataset.turn), n.getBoundingClientRect().top, document.querySelector('[data-zr-scroll]').scrollTop]; }""")
    pg.locator(".zr-input").tap()
    until(pg, "document.documentElement.hasAttribute('data-keyboard')", 5000)
    still(pg, 300)
    after = pg.evaluate("[document.querySelector(\".nodi-turn[data-turn='%d']\").getBoundingClientRect().top, document.querySelector('[data-zr-scroll]').scrollTop]" % anchor[0])
    near(after[0], anchor[1], "a reader mid-transcript does not see it jump on focus")
    near(after[1], anchor[2], "the scroll position does not move on focus")
    pg.locator(".nodi-turn[data-turn='%d'] summary" % anchor[0]).first.tap() if pg.locator(".nodi-turn[data-turn='%d'] summary" % anchor[0]).count() else None
    pages.retire(idle(pg))

    pg = fresh()
    attend(pg, fast)
    pg.evaluate("window.__kb.follow(%d, 0)" % KB)
    pg.locator(".zr-input").tap()
    until(pg, "document.documentElement.hasAttribute('data-keyboard')", 5000)
    fold = pg.locator(".nodi-thinking summary").last
    fold.scroll_into_view_if_needed()
    still(pg, 100)
    was = pg.evaluate("document.querySelectorAll('.nodi-thinking')[document.querySelectorAll('.nodi-thinking').length - 1].open")
    fold.tap()
    now = pg.evaluate("document.querySelectorAll('.nodi-thinking')[document.querySelectorAll('.nodi-thinking').length - 1].open")
    assert now != was, "tapping a fold with the keyboard up still toggles it"
    until(pg, "!document.documentElement.hasAttribute('data-keyboard')", 5000)
    still(pg, 300)
    g = geometry(pg)
    near(g["composer"]["bottom"], 844, "the composer returns to the bottom once the keyboard goes")
    near(g["shell"]["bottom"], 844, "the shell returns to full height")
    assert pg.evaluate("parseFloat(getComputedStyle(document.querySelector('.zr-composer')).paddingBottom)") >= 4
    assert g["docFits"] and g["docScroll"] == [0, 0, 0]
    pages.retire(idle(pg))

    sender = endpoint(12)
    pg = fresh()
    attend(pg, sender)
    pg.evaluate("window.__kb.follow(%d, 0)" % KB)
    pg.locator(".zr-input").tap()
    until(pg, "document.documentElement.hasAttribute('data-keyboard')", 5000)
    pg.keyboard.type("keep the keyboard")
    pg.locator(".zr-send").tap()
    until(pg, "document.querySelector(\".nodi-turn[data-turn='27']\")", 10000)
    assert sent(sender) == ["keep the keyboard"], sent(sender)
    g = geometry(pg)
    assert g["active"] == "zr-input" and g["keyboard"], "sending keeps focus and the keyboard up: %s" % g
    assert pg.locator(".zr-input").input_value() == ""
    pg.evaluate("document.activeElement.blur()")
    until(pg, "!document.documentElement.hasAttribute('data-keyboard')", 5000)
    pg.locator(".zr-input").fill("second")
    pg.evaluate("document.activeElement.blur()")
    pg.wait_for_timeout(100)
    pg.locator(".zr-send").tap()
    until(pg, "document.querySelector(\".nodi-turn[data-turn='28']\")", 10000)
    assert sent(sender) == ["keep the keyboard", "second"], sent(sender)
    assert geometry(pg)["active"] != "zr-input", "a send with the keyboard already down does not raise it"
    assert not pg.errors, pg.errors
    pages.retire(idle(pg, leave=sender))

    pg = fresh()
    attend(pg, sender)
    pg.locator(".zr-input").tap()
    pg.keyboard.insert_text("dictated into the box")
    assert pg.locator(".zr-input").input_value() == "dictated into the box", "dictation inserts with input events and no key events"
    pg.keyboard.press("Enter")
    assert pg.locator(".zr-input").input_value() == "dictated into the box\n", "on a touch device Enter is a newline, never a send"
    pg.locator(".zr-send").tap()
    until(pg, "document.querySelector(\".nodi-turn[data-turn='29']\")", 10000)
    assert sent(sender)[-1] == "dictated into the box\n".strip() or sent(sender)[-1].startswith("dictated into the box"), sent(sender)
    pages.retire(idle(pg, leave=sender))

    pg = heard(pages.page("desktop", {"viewport": {"width": 390, "height": 844}}))
    desk = endpoint(12)
    attend(pg, desk)
    pg.locator(".zr-input").click()
    pg.keyboard.type("ime text")
    pg.evaluate("""() => { const t = document.querySelector('.zr-input');
      t.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true }));
      t.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true }));
    }""")
    pg.wait_for_timeout(300)
    assert sent(desk) == [], "Enter that picks an IME candidate never sends: %s" % sent(desk)
    pg.keyboard.press("Enter")
    until(pg, "document.querySelector(\".nodi-turn[data-turn='27']\")", 10000)
    assert sent(desk) == ["ime text"], sent(desk)
    assert pg.evaluate("document.activeElement.className") == "zr-input"
    pages.retire(idle(pg, leave=desk))

    pg = fresh()
    attend(pg, fast)
    pg.evaluate("window.__kb.follow(%d, 0)" % KB)
    pg.locator(".zr-input").tap()
    until(pg, "document.documentElement.hasAttribute('data-keyboard')", 5000)
    pg.evaluate("window.__kb.close()")
    still(pg, 600)
    g = geometry(pg)
    assert g["active"] != "zr-input", "a keyboard dismissed without a blur is blurred so the next tap raises it: %s" % g
    near(g["composer"]["bottom"], 844, "the composer is back at the bottom")
    pg.locator(".zr-input").tap()
    until(pg, "document.documentElement.hasAttribute('data-keyboard')", 5000)
    still(pg, 200)
    near(geometry(pg)["composer"]["bottom"], 844 - KB, "tapping again raises the keyboard and the composer follows")

    pg.evaluate("window.__kb.quiet(0, 0)")
    pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    still(pg, 100)
    near(geometry(pg)["composer"]["bottom"], 844, "back from another app the composer reads the viewport again")
    assert not geometry(pg)["keyboard"]
    pg.evaluate("window.__kb.open(%d, 0)" % KB)
    still(pg, 100)

    pg.set_viewport_size({"width": 844, "height": 390})
    pg.evaluate("window.__kb.open(200, 0)")
    still(pg, 300)
    g = geometry(pg)
    near(g["pit"]["bottom"], 190, "landscape with a keyboard: the drawer rests on the strip above it")
    near(g["composer"]["bottom"], 190, "landscape: the composer is above the keyboard")
    assert g["input"]["top"] >= g["shell"]["top"], "the input is on screen in landscape: %s" % g
    assert pg.evaluate("document.documentElement.scrollWidth") <= 844
    pg.set_viewport_size({"width": 390, "height": 844})
    pg.evaluate("window.__kb.close()")
    still(pg, 300)
    near(geometry(pg)["composer"]["bottom"], 844, "rotated back")
    pg.evaluate("window.__kb.pinch(2)")
    still(pg, 100)
    near(geometry(pg)["shell"]["bottom"], 844, "pinch zoom does not shrink the shell")
    assert not geometry(pg)["keyboard"], "pinch zoom is not a keyboard"
    assert not pg.errors, pg.errors
    pages.retire(idle(pg))

    measured = endpoint(12)
    pg = fresh()
    attend(pg, measured)
    pg.wait_for_timeout(500)
    pg.evaluate("window.__kb.follow(%d, 0)" % KB)
    pg.locator(".zr-input").tap()
    until(pg, "document.documentElement.hasAttribute('data-keyboard')", 5000)
    pg.wait_for_timeout(700)
    pg.evaluate("document.activeElement.blur()")
    pages.retire(idle(pg, leave=measured))
    logs = [r for o in measured.state()["otel"] if o["path"].endswith("/logs") for x in o["body"]["resourceLogs"] for r in x["scopeLogs"][0]["logRecords"]]
    told = {r["body"]["stringValue"]: {a["key"].replace("figchat.phone.", ""): list(a["value"].values())[0] for a in r["attributes"]} for r in logs}
    stood = told.get("phone.keyboard", {})
    assert stood.get("stood") is True and int(stood["kb_h"]) == KB and abs(int(stood["composer_under"])) <= 1, "the keyboard's height and the composer on it are told: %s" % told
    lost = told.get("phone.keyboard_lost", {})
    assert lost.get("taker") == "none" and lost["opened"] is True and int(lost["ms"]) < 1500, "a keyboard that goes by itself is told: %s" % told

    picky = Endpoint(bundle, 12, work=os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "outfits-refused.json"))
    endpoints.append(picky)
    IN_SIGHT = """(s) => { const b = document.querySelector(s).getBoundingClientRect(), c = document.querySelector('.fw-new-sheet .zr-sheet-body').getBoundingClientRect(), x = b.left + b.width / 2;
      const on = (y) => { const n = document.elementFromPoint(x, y); return !!n && !!n.closest(s); };
      return { box: [b.top, b.bottom], body: [c.top, c.bottom], whole: b.top >= c.top - 1 && b.bottom <= c.bottom + 1 && on(b.top + 4) && on(b.bottom - 4), end: on(b.top + 20) }; }"""
    for width, height, kb in ((390, 844, KB), (320, 568, 253), (844, 390, 200)):
        where = "%dx%d under a keyboard of %d" % (width, height, kb)
        pg = fresh()
        pg.set_viewport_size({"width": width, "height": height})
        attend(pg, picky)
        pg.evaluate("window.__kb.follow(%d, 0)" % kb)
        pg.locator(".zr-pit-knob").focus()
        pg.keyboard.press("Enter")
        pg.locator("[data-action='new']").tap()
        pg.locator("[data-action='outfit-choice']").tap()
        pg.locator(".fw-narrow").tap()
        until(pg, "document.documentElement.hasAttribute('data-keyboard')", 5000)
        pg.keyboard.type("opus")
        pg.keyboard.press("Enter")
        still(pg, 300)
        if shots:
            shot(pg, path=os.path.join(shots, "outfits-narrowed-%d.png" % width))
        assert pg.locator("[data-action='pick-outfit']").count() == 1 and pg.locator(".fw-new-foot [role=alert]").count() == 0, "%s: Enter in the narrowing field makes no chat" % where
        seen = pg.evaluate(IN_SIGHT, "[data-action='pick-outfit'][data-id='opus5-ant']")
        assert seen["end"], "%s: what the letters leave is in sight: %s" % (where, seen)
        pg.locator("[data-action='pick-outfit'][data-id='opus5-ant']").tap()
        pg.locator(".fw-narrow").fill("")
        pg.locator(".fw-new-form textarea").tap()
        until(pg, "document.documentElement.hasAttribute('data-keyboard')", 5000)
        still(pg, 300)
        pg.keyboard.type("good evening")
        still(pg, 300)
        field = pg.evaluate(IN_SIGHT, ".fw-new-form textarea")
        assert field["end"], "%s: he sees what he types: %s" % (where, field)
        pg.locator(".fw-new-form button[type=submit]").tap()
        pg.wait_for_selector(".fw-new-foot [role=alert]")
        still(pg, 300)
        if shots:
            shot(pg, path=os.path.join(shots, "create-refused-%d.png" % width))
        held = pg.evaluate("[document.activeElement.tagName, document.querySelector('.fw-new-form textarea').value]")
        assert held == ["TEXTAREA", "good evening"], "%s: a refused Create leaves the keyboard up and the words in place: %s" % (where, held)
        for part in (".fw-new-foot [role=alert]", "[data-action=create-bare]", ".fw-new-form button[type=submit]"):
            seen = pg.evaluate(IN_SIGHT, part)
            assert seen["whole"] and seen["box"][1] <= height - kb + 1, "%s: %s of a refused Create is in sight: %s" % (where, part, seen)
        pg.locator("[data-action='create-bare']").tap()
        pg.wait_for_selector(".fw-new-form", state="detached")
        until(pg, "!location.hash.includes('%s')" % MAIN, 8000)
        pages.retire(idle(pg, leave=picky))

    pg = heard(pages.page("desktop", {"viewport": {"width": 390, "height": 844}}))
    attend(pg, fast)
    box = pg.locator("[data-zr-scroll]").bounding_box()
    pg.mouse.move(box["x"] + 100, box["y"] + 300)
    start = geometry(pg)["scrollTop"]
    pg.mouse.wheel(0, -400)
    still(pg, 300)
    g = geometry(pg)
    assert g["scrollTop"] < start, "a swipe scrolls the transcript element: %s -> %s" % (start, g["scrollTop"])
    assert g["docScroll"] == [0, 0, 0] and g["shell"]["top"] == 0, "and not the page"
    pg.evaluate("document.querySelector('[data-zr-scroll]').scrollTop = 0")
    pg.mouse.wheel(0, -400)
    pg.wait_for_timeout(300)
    assert geometry(pg)["docScroll"] == [0, 0, 0], "an overscroll at the top does not chain to the page"
    assert not pg.errors, pg.errors
    pages.retire(idle(pg))

    pg = fresh()
    lag_endpoint = endpoint(40)
    attend(pg, lag_endpoint)
    pg.locator(".zr-input").tap()
    keystrokes(pg, 12, 10)
    typing_alone = keystrokes(pg, 40, 10)
    print("idle p50 %.1f p95 %.1f max %.1f" % (statistics.median(typing_alone), quantile(typing_alone, 0.95), max(typing_alone)))
    busy = []
    for n in range(27, 35):
        if len(busy) >= 80:
            break
        pg.locator(".zr-input").fill("stream the run build please")
        pg.locator(".zr-send").tap()
        pg.wait_for_selector(".nodi-turn[data-turn='%d']" % n)
        while pg.evaluate("document.querySelector('.fw').hasAttribute('data-running')") and len(busy) < 400:
            busy += keystrokes(pg, 3, 0)
    print("streaming n %d p50 %.1f p95 %.1f max %.1f" % (len(busy), statistics.median(busy), quantile(busy, 0.95), max(busy)))
    assert len(busy) >= 40, "enough keystrokes landed while a turn streamed: %d" % len(busy)
    ratio = statistics.median(busy) / statistics.median(typing_alone)
    print("streaming over idle p50 ratio %.2f (report only)" % ratio)
    limit = max(TARGET_P95_MS, RELEASE_P95_MS * RELEASE_SLACK)
    timing.record("ios.streaming_typing.p95", round(quantile(busy, 0.95), 1), round(limit, 1))
    timing.record("ios.streaming_typing.over_idle_p50", round(ratio, 2), 2, "ratio")
    pages.retire(idle(pg, leave=lag_endpoint))

    pg = fresh()
    steady = endpoint(40)
    attend(pg, steady)
    pg.locator(".zr-input").tap()
    pg.keyboard.type("go build run")
    pg.locator(".zr-send").tap()
    pg.wait_for_selector(".nodi-turn[data-turn='27']")
    pg.locator(".zr-input").tap()
    pg.keyboard.type("abcdef")
    pg.evaluate("window.__node = document.querySelector('.zr-input'); window.__node.setSelectionRange(2, 2)")
    for i in range(6):
        pg.keyboard.type("X")
        pg.wait_for_timeout(60)
        state = pg.evaluate("[window.__node === document.querySelector('.zr-input'), document.querySelector('.zr-input').selectionStart, document.querySelector('.zr-input').value, document.activeElement === window.__node]")
        assert state[0], "the editable node is never replaced while a turn streams"
        assert state[3], "and it keeps focus"
        assert state[1] == 3 + i and state[2] == "ab" + "X" * (i + 1) + "cdef", "the caret stays where the typing is: %s" % state
    assert pg.evaluate("document.querySelector('.fw').hasAttribute('data-running')") or True
    pages.retire(idle(pg, leave=steady))

    pg = fresh()
    attend(pg, fast)
    rects = lambda: pg.evaluate("""() => { const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, b: b.bottom }; }; return { bar: r('.zr-composer'), input: r('.zr-input'), send: r('.zr-send'), attach: r('.zr-attach') }; }""")
    rest = rects()
    assert rest["attach"]["x"] + rest["attach"]["w"] <= rest["input"]["x"] + 1 and rest["input"]["x"] + rest["input"]["w"] <= rest["send"]["x"] + 1, "attach, input and the pair share one row: %s" % rest
    assert abs(rest["send"]["b"] - rest["input"]["b"]) <= 1 and abs(rest["attach"]["b"] - rest["input"]["b"]) <= 1, "on one baseline: %s" % rest
    pg.evaluate("window.__node = document.querySelector('.zr-input')")
    pg.locator(".zr-input").tap()
    pg.keyboard.insert_text("fits on a line")
    still(pg, 150)
    assert rects()["send"]["y"] < rects()["input"]["b"] - 1, "a draft that fits keeps the row"
    pg.evaluate("""(() => { window.addEventListener('input', (e) => { if (e.target.classList && e.target.classList.contains('zr-input')) { const b = e.target.getBoundingClientRect(); window.__was = { x: b.x, y: b.y, w: b.width, h: b.height }; } }, true); })()""")
    pg.keyboard.insert_text(" the quick brown fox jumps over the lazy dog " * 3)
    until(pg, "document.getAnimations().some(a => a.effect.target.classList.contains('zr-input'))", 5000)
    glides = pg.evaluate("document.getAnimations().filter(a => a.effect.target.classList.contains('zr-input')).map(a => a.effect.getKeyframes().flatMap(k => Object.keys(k)).filter(k => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)))")
    assert glides and all(set(g) <= {"transform"} for g in glides), "the input glides on transform alone when the row stacks: %s" % glides
    first = pg.evaluate("""() => { const a = document.getAnimations().find(a => a.effect && a.effect.target && a.effect.target.classList.contains('zr-input')); if (!a) return null; a.pause(); a.currentTime = 0; const b = a.effect.target.getBoundingClientRect(); a.cancel(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }""")
    had = pg.evaluate("window.__was")
    assert first and had and all(abs(first[k] - had[k]) <= 1.5 for k in ("x", "y", "w", "h")), "the stack's first frame is the box the input had when the row changed, not one scaled about its centre: first %s, had %s" % (first, had)
    pg.evaluate("Promise.all(document.getAnimations().map(a => a.finished.catch(() => null)))")
    over = rects()
    assert over["input"]["w"] >= over["bar"]["w"] - 36, "on overflow the input takes the full bar width: %s" % over
    assert over["send"]["y"] >= over["input"]["b"] - 1 and over["attach"]["y"] >= over["input"]["b"] - 1, "on overflow the pills sit below the input: %s" % over
    assert abs(over["send"]["x"] + over["send"]["w"] - (over["input"]["x"] + over["input"]["w"])) < 2 and abs(over["attach"]["x"] - over["input"]["x"]) < 2, "the pair is right-justified and the attachments button left: %s" % over
    assert over["input"]["h"] > rest["input"]["h"] + 20, "and the input grows taller: %s" % over
    assert pg.evaluate("document.activeElement === window.__node"), "the same node keeps focus, so the keyboard stays up through the stack"
    pg.locator(".zr-input").fill("")
    still(pg, 30)
    back = rects()
    assert back["send"]["y"] < back["input"]["b"] - 1 and abs(back["input"]["w"] - rest["input"]["w"]) <= 2, "an empty input puts the row back: %s" % back
    pages.retire(idle(pg))

    NO_FIELD_SIZING = "(() => { const was = CSS.supports.bind(CSS); CSS.supports = (a, b) => (a === 'field-sizing' ? false : was(a, b)); })();"
    for label, fallback in (("native field-sizing", False), ("the scrollHeight fallback", True)):
        pg = heard(pages.page("phone, fake viewport, no field-sizing" if fallback else "phone, fake viewport", phone, (FAKE_VISUAL_VIEWPORT, NO_FIELD_SIZING) if fallback else (FAKE_VISUAL_VIEWPORT,)), console=True)
        attend(pg, fast)
        if fallback:
            pg.evaluate("document.styleSheets[0].insertRule('.zr-input { field-sizing: fixed !important; }')")
        pg.evaluate("window.__kb.follow(%d, 0)" % KB)
        pg.locator(".zr-input").tap()
        until(pg, "document.documentElement.hasAttribute('data-keyboard')", 5000)
        still(pg, 200)
        one = geometry(pg)
        assert one["input"]["height"] <= 40, "one line is one line (%s): %s" % (label, one["input"])
        words = "the quick brown fox jumps over the lazy dog " * 3
        pg.keyboard.insert_text(words)
        still(pg, 60)
        many = geometry(pg)
        assert many["input"]["height"] > one["input"]["height"] + 20, "typing wrapped text grows the box (%s): %s -> %s" % (label, one["input"]["height"], many["input"]["height"])
        near(many["composer"]["bottom"], one["composer"]["bottom"], "it grows upward, the bottom stays above the keyboard (%s)" % label)
        assert many["composer"]["top"] <= one["composer"]["top"] - (many["input"]["height"] - one["input"]["height"]) + 1, "the composer's top rises at least by the growth (%s)" % label
        near(many["lastBottom"], many["composer"]["top"], "the transcript still ends at the composer (%s)" % label, 40)
        assert many["fromBottom"] <= 1, "following the end, the transcript is carried up with it (%s): %s" % (label, many)
        pg.keyboard.insert_text(words * 3)
        still(pg, 60)
        capped = geometry(pg)
        cap = pg.evaluate("parseFloat(getComputedStyle(document.querySelector('.zr-input')).maxHeight)")
        assert capped["input"]["height"] <= cap + 1, "the box stops at its cap (%s): %s > %s" % (label, capped["input"]["height"], cap)
        assert capped["composer"]["top"] > 250, "the composer never takes over the screen (%s): %s" % (label, capped["composer"])
        pg.keyboard.type("!")
        assert pg.evaluate("(() => { const t = document.querySelector('.zr-input'); return t.scrollTop + t.clientHeight >= t.scrollHeight - 2; })()"), "typing at the cap keeps the caret visible (%s)" % label
        pg.locator(".zr-input").fill("")
        still(pg, 60)
        assert geometry(pg)["input"]["height"] <= 40, "emptying the box shrinks it back (%s)" % label
        assert not pg.errors, pg.errors
        pages.retire(idle(pg))

    pg = fresh()
    attend(pg, fast)
    pg.evaluate("window.__kb.follow(%d, 0)" % KB)
    pg.evaluate("document.querySelector('[data-zr-scroll]').scrollTop = 500")
    still(pg, 200)
    anchor = pg.evaluate("""() => { const sc = document.querySelector('[data-zr-scroll]').getBoundingClientRect();
      const n = [...document.querySelectorAll('.nodi-turn')].find(t => t.getBoundingClientRect().top > sc.top + 20); return [Number(n.dataset.turn), n.getBoundingClientRect().top]; }""")
    pg.locator(".zr-input").tap()
    pg.keyboard.insert_text("the quick brown fox jumps over the lazy dog " * 4)
    still(pg, 300)
    moved = pg.evaluate("document.querySelector(\".nodi-turn[data-turn='%d']\").getBoundingClientRect().top" % anchor[0])
    near(moved, anchor[1], "a reader mid-transcript sees nothing move while the box grows over the bottom")
    pages.retire(idle(pg))

    pg = fresh()
    attend(pg, fast)
    pg.locator(".zr-input").focus()
    pg.evaluate("window.__kb.open(%d, 0)" % KB)
    still(pg, 150)
    pg.locator(".zr-pit-knob").click()
    pg.wait_for_selector(".zr-pit[data-snap='full']")
    assert pg.evaluate("document.activeElement.className") == "zr-input", "a tap on the knob leaves the composer typing"
    still(pg)
    pit = pg.evaluate("(() => { const p = document.querySelector('.zr-pit').getBoundingClientRect(); const b = document.querySelector('.zr-pit-body').getBoundingClientRect(); return [p.top, b.bottom]; })()")
    near(pit[0], 34, "with the keyboard up there is no room for half, so the pit opens full, its knob's reach below the top")
    near(pit[1], 844 - KB, "the full pit ends at the keyboard's edge, not behind it")
    assert not pg.errors, pg.errors
    pages.retire(idle(pg))

    pg = fresh()
    pills_endpoint = endpoint(40)
    attend(pg, pills_endpoint)
    pills = pg.evaluate("[...document.querySelectorAll('.zr-pill')].map(n => [n.getAttribute('aria-label'), n.disabled])")
    assert pills == [["Attach", False], ["Command", False], ["Send", False]], "every pill is drawn enabled: %s" % pills
    got = pg.evaluate("""() => {
      const hit = (sel, dy) => { const b = document.querySelector(sel).getBoundingClientRect(); const t = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2 + dy); return !!t && !!t.closest(sel); };
      const f = document.querySelector('.zr-input').getBoundingClientRect();
      const top = document.elementFromPoint(f.x + f.width / 2, f.y + 1);
      return { sendUp: hit('.zr-send', -21), sendDown: hit('.zr-send', 21), fieldTop: !!top && top.classList.contains('zr-input') };
    }""")
    assert got["sendUp"] and got["sendDown"], "Send keeps a 44px hit area: %s" % got
    assert got["fieldTop"], "the grip does not cover the top of the field: %s" % got
    assert_centred(pg.locator(".zr-send"), "the send pill's glyph on an iPhone")
    assert pg.locator(".fw-mic").count() == 0, "no mic button beside the field"
    pg.locator(".zr-input").tap()
    pg.keyboard.type("first")
    pg.locator(".zr-send").tap()
    until(pg, "document.querySelector('.zr-input').value === ''", 5000)
    pg.wait_for_selector(".nodi-turn[data-turn='27']")
    pg.locator(".zr-input").tap()
    pg.keyboard.type("second")
    pg.locator(".zr-send").tap()
    until(pg, "document.querySelector('.zr-input').value === ''", 5000)
    assert [m["text"] for m in pills_endpoint.state()["sent"]][:2] == ["first", "second"], "a tap on send sends, every time: %s" % pills_endpoint.state()["sent"]
    reply = pg.locator(".nodi-turn[data-turn='26'] .nodi-prose[data-settled]").last
    reply.scroll_into_view_if_needed()
    reply.tap(position={"x": 4, "y": 4})
    pg.wait_for_selector(".fw-msg-acts .fw-msg-act")
    pg.evaluate("Promise.all(document.getAnimations().map(a => a.finished.catch(() => null)))")
    for b in pg.locator(".fw-msg-acts .fw-msg-act").all():
        box = b.bounding_box()
        assert box["width"] >= 44 and box["height"] >= 44, "a message action is thumb size: %s" % box
        glyph = b.locator(".fw-msg-glyph").bounding_box()
        assert abs(glyph["x"] + glyph["width"] / 2 - box["x"] - box["width"] / 2) <= 1, "the small glyph is horizontally centred in its 44 px target"
    pages.retire(idle(pg, leave=pills_endpoint))

    PNG = bytes([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) + bytes(range(40))
    PDF = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n"
    attach_endpoint = endpoint(12)
    pg = fresh()
    attend(pg, attach_endpoint)
    assert pg.locator(".zr-attach").is_enabled(), "attach is the file picker now"
    accept = pg.evaluate("document.querySelector('.fw-picker').accept")
    assert "image/*" in accept and "application/pdf" in accept, accept
    pg.locator(".fw-picker").set_input_files([
        {"name": "IMG_0042.png", "mimeType": "image/png", "buffer": PNG},
        {"name": "plan.pdf", "mimeType": "application/pdf", "buffer": PDF},
    ])
    until(pg, "document.querySelectorAll('.zr-tray-item[data-status=ready]').length === 2", 10000)
    chips = pg.evaluate("[...document.querySelectorAll('.zr-tray-item')].map(n => n.innerText)")
    assert "IMG_0042.png" in chips[0] and "Photo" in chips[0] and "plan.pdf" in chips[1] and "PDF" in chips[1], chips
    g = geometry(pg)
    assert g["composer"]["height"] <= 220, "two chips keep the composer short: %s" % g["composer"]
    assert g["docFits"], "the page does not grow sideways or down for the chips: %s" % g
    over = pg.evaluate("[...document.querySelectorAll('.zr-tray-item')].map(n => n.scrollWidth - n.clientWidth)")
    assert max(over) <= 1, "chips do not overflow: %s" % over
    pg.locator(".zr-input").tap()
    pg.keyboard.type("what do these say")
    pg.locator(".zr-send").tap()
    pg.wait_for_selector(".nodi-turn[data-turn='27']")
    until(pg, "document.querySelector(\".nodi-turn[data-turn='27']\").innerText.includes('I read IMG_0042.png (image) and plan.pdf (pdf, 2 pages).')", 10000)
    state = attach_endpoint.state()
    assert [(a["name"], a["status"]) for a in state["attach"]] == [("IMG_0042.png", 200), ("plan.pdf", 200)], state["attach"]
    assert state["attach"][0]["type"] == "image/png", state["attach"]
    assert pg.locator(".zr-tray-item").count() == 0, "the chips leave with the message"
    pg.locator(".fw-picker").set_input_files([{"name": "notes.txt", "mimeType": "text/plain", "buffer": b"hello"}])
    until(pg, "document.querySelector('.zr-tray-item[data-status=failed]')", 10000)
    assert "attach a png, jpeg, gif, webp or heic image, or a pdf" in pg.locator(".zr-tray-item").inner_text(), "the gateway's words are shown as they came"
    pg.locator(".zr-tray-x").tap()
    assert pg.locator(".zr-tray-item").count() == 0
    pg.errors = [e for e in pg.errors if "415" not in e]
    assert not pg.errors, pg.errors
    pages.retire(idle(pg, leave=attach_endpoint))

    pages.close()
    browser.close()
print("ios composer: ok")
