import atexit
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

from figchat_kit import DRAFT, FAKE_VISUAL_VIEWPORT, MAIN, Door, LeakError, Pages, prove_leak_check, prove_shot_admission, sample_idle_frames, until

bundle = os.path.abspath(sys.argv[1])
fx = json.load(open(sys.argv[2]))

doors = []
atexit.register(lambda: [d.stop() for d in doors])

STANDALONE = """() => { const inner = [];
  for (const sheet of document.styleSheets) for (const rule of sheet.cssRules) if (rule instanceof CSSMediaRule && rule.conditionText.includes('display-mode: standalone')) for (const r of rule.cssRules) inner.push(r.cssText);
  const s = new CSSStyleSheet(); s.replaceSync(inner.join('\\n')); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; return inner.length; }"""

HELD_LOOK = """(css) => {
  const m = document.createElement('meta'); m.name = 'apple-mobile-web-app-status-bar-style'; m.content = 'black-translucent'; document.head.appendChild(m);
  const s = new CSSStyleSheet(); s.replaceSync(css); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s];
  return getComputedStyle(document.querySelector('.fw-status')).position; }"""

OVERRIDABLE = """() => {
  const pat = /env\\(safe-area-inset-(top|right|bottom|left)((?:,[^()]*)?)\\)|100lvh/g;
  const sub = (t) => t.replace(pat, (m, side, fb) => side ? 'var(--t-safe-' + side + ', env(safe-area-inset-' + side + (fb || '') + '))' : 'var(--t-lvh, 100lvh)');
  let done = 0, lost = [];
  const walk = (host) => { const list = host.cssRules; for (let i = 0; i < list.length; i++) { const r = list[i];
    if (!(r instanceof CSSStyleRule) && r.cssRules) { walk(r); continue; }
    if (!(r instanceof CSSStyleRule)) continue;
    const text = r.cssText; pat.lastIndex = 0; if (!pat.test(text)) continue; pat.lastIndex = 0;
    host.deleteRule(i); try { host.insertRule(sub(text), i); done++; } catch (e) { host.insertRule(text, i); lost.push(text.slice(0, 60)); } } };
  for (const s of [...document.styleSheets, ...document.adoptedStyleSheets]) { try { walk(s); } catch (e) { if (!String(e).includes('SecurityError')) throw e; } }
  return { done, lost }; }"""

GEO = """() => {
  const r = (s) => { const n = document.querySelector(s); if (!n) return null; const b = n.getBoundingClientRect(); return { t: b.top, b: b.bottom, l: b.left, r: b.right }; };
  const input = document.querySelector('.zr-input').getBoundingClientRect();
  const hit = document.elementFromPoint(input.left + input.width / 2, input.top + input.height / 2);
  const root = getComputedStyle(document.documentElement);
  return { shell: r('.zr-shell'), status: r('.fw-status'), glyph: r('.fw-status-glyph'), input: r('.zr-input'), composer: r('.zr-composer'),
    tappable: !!hit && (hit === document.querySelector('.zr-input') || document.querySelector('.zr-input').contains(hit)),
    scroll: [scrollX, scrollY, document.documentElement.scrollTop, document.body.scrollTop],
    keyboard: document.documentElement.hasAttribute('data-keyboard'),
    focused: document.activeElement === document.querySelector('.zr-input'),
    active: document.activeElement ? document.activeElement.tagName.toLowerCase() + (document.activeElement.className ? '.' + String(document.activeElement.className).split(' ')[0] : '') : 'none',
    hit: hit ? hit.tagName.toLowerCase() + (hit.className ? '.' + String(hit.className).split(' ')[0] : '') : 'none',
    draft: document.querySelector('.zr-input').value,
    vvh: root.getPropertyValue('--zr-vv-h').trim() || '-', kb: root.getPropertyValue('--zr-kb').trim() || '-',
    body: Math.round(document.body.getBoundingClientRect().height) };
}"""


def problems(row, o, g, safe, clear, st):
    typing = st["typing"]
    w, h = fx["phone"][o]
    kb = fx["kb"][o] if typing else 0
    floor = h - kb - (0 if typing else clear)
    rules = [
        (g["shell"]["b"] >= h - kb - 1 if typing else abs(g["shell"]["b"] - h) <= 1, "the shell reaches the keyboard or the bottom of the window"),
        (g["scroll"] == [0, 0, 0, 0], "the page itself is not scrolled"),
        (g["keyboard"] == typing, "a keyboard is counted only while one is up"),
        (st["focus"] is None or g["focused"] == st["focus"], "the composer keeps its focus while the keyboard is up, and is let go after a dismissal"),
        (st["pressed"] is None or g["pressed"], "the element the user pressed keeps its focus"),
        (g["status"]["t"] == 0, "the top bar starts at the top edge"),
        (g["glyph"]["t"] >= safe["top"], "the top bar's row starts below the status bar"),
        (g["input"]["t"] >= g["status"]["b"], "the composer sits below the top bar"),
        (g["input"]["b"] <= floor and (not typing or g["composer"]["b"] <= floor + 1), "the composer is whole, clear of the home indicator or the keyboard"),
        (g["composer"]["b"] >= floor - fx["composer_reach"], "the composer sits at the bottom, not mid-screen"),
        (g["input"]["l"] >= safe["left"] and g["input"]["r"] <= w - safe["right"], "the composer is clear of the notch"),
        (g["tappable"], "a tap on the composer lands on it"),
        (fx["draft"] in g["draft"] and all(t in g["draft"] for t in st["typed"]), "the typed draft is kept, and what was typed after it is in it"),
    ]
    return [why for ok, why in rules if not ok]


def rows():
    for row in fx["rows"]:
        yield dict(row, look="dev")
    m = fx["matrix"]
    for model in m["models"]:
        for look in m["looks"]:
            for engine in m["engines"]:
                yield dict(model, engine=engine, look=look, display="standalone", safe=True, name="%s, %s look, %s" % (model["name"], look, engine))


failed = []
with sync_playwright() as p:
    engines = {}
    if fx.get("canaries_only"):
        for engine in fx["canaries_only"]:
            pages = Pages(getattr(p, engine).launch())
            w, h = fx["phone"]["portrait"]

            def canary_page(pages=pages, engine=engine):
                if engine == "webkit":
                    phone = dict(p.devices["iPhone 15"], viewport={"width": w, "height": h}, screen={"width": w, "height": h})
                    pg = pages.page("iphone", phone, (FAKE_VISUAL_VIEWPORT,))
                else:
                    pg = pages.page("cdp", dict(viewport={"width": w, "height": h}, device_scale_factor=3, is_mobile=True, has_touch=True), (FAKE_VISUAL_VIEWPORT,), shared=False)
                d = Door(bundle, 12)
                doors.append(d)
                pg.goto(d.url + "#/gluck/" + MAIN)
                until(pg, "!!document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'")
                return pg

            idle = canary_page()
            print("     %s fig idle frames: %s" % (engine, sample_idle_frames(idle)))
            try:
                pages.retire(idle)
            except LeakError as e:
                print("     %s fig idle page at retire (a measurement, not a row): %s" % (engine, str(e).splitlines()[0]))
            prove_leak_check(pages, canary_page, lambda line, engine=engine: print("     %s %s" % (engine, line)))
            prove_shot_admission(pages, canary_page, lambda line, engine=engine: print("     %s %s" % (engine, line.strip())))
            pages.close()
            pages.browser.close()
        print("canaries: ok")
        sys.exit(0)
    ordered = list(rows())
    if fx.get("order") == "reverse":
        ordered.reverse()
    for row in ordered:
        w, h = fx["phone"]["portrait"]
        if row["engine"] not in engines:
            engines[row["engine"]] = Pages(getattr(p, row["engine"]).launch())

            def canary_page(pages=engines[row["engine"]], engine=row["engine"]):
                if engine == "webkit":
                    phone = dict(p.devices["iPhone 15"], viewport={"width": w, "height": h}, screen={"width": w, "height": h})
                    pg = pages.page("iphone", phone, (FAKE_VISUAL_VIEWPORT,))
                else:
                    pg = pages.page("cdp", dict(viewport={"width": w, "height": h}, device_scale_factor=3, is_mobile=True, has_touch=True), (FAKE_VISUAL_VIEWPORT,), shared=False)
                d = Door(bundle, 12)
                doors.append(d)
                pg.goto(d.url + "#/gluck/" + MAIN)
                until(pg, "!!document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'")
                return pg

            prove_leak_check(engines[row["engine"]], canary_page, lambda line: print("     %s %s" % (row["engine"], line)))
        pages = engines[row["engine"]]
        if row["engine"] == "webkit":
            phone = dict(p.devices["iPhone 15"])
            phone["viewport"] = {"width": w, "height": h}
            phone["screen"] = {"width": w, "height": h}
            pg = pages.page("iphone", phone, (FAKE_VISUAL_VIEWPORT,))
        else:
            pg = pages.page("cdp", dict(viewport={"width": w, "height": h}, device_scale_factor=3, is_mobile=True, has_touch=True), (FAKE_VISUAL_VIEWPORT,), shared=False)
        ctx = pg.context
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        d = Door(bundle, 12)
        doors.append(d)
        pg.goto(d.url + "#/gluck/" + MAIN)
        until(pg, "!!document.querySelector('.fw') && document.querySelector('.fw').dataset.link === 'live'")
        if row["display"] == "standalone":
            assert pg.evaluate(STANDALONE) >= 2, "%s: the home screen rules apply" % row["name"]
        if row["look"] == "held":
            assert pg.evaluate(HELD_LOOK, fx["held_look_css"]) == "relative", "%s: the held look's top bar is in the shell's flow" % row["name"]
        cdp = ctx.new_cdp_session(pg) if row.get("safe") and row["engine"] == "chromium" else None
        drawn = row.get("safe") and row["engine"] == "webkit"
        if drawn or row.get("lvh"):
            o = pg.evaluate(OVERRIDABLE)
            assert o["done"] > 0 and not o["lost"], "%s: the safe areas and lvh are overridable: %s" % (row["name"], o)
        none = {"top": 0, "bottom": 0, "left": 0, "right": 0}
        safe = fx["safe_bar_outside"] if row.get("bar") == "outside" else fx["safe"]
        held_at = {"stale": None, "zero": 0, "near": fx["near_zero"]}

        def insets(o):
            if cdp:
                cdp.send("Emulation.setSafeAreaInsetsOverride", {"insets": safe[o]})
            if drawn:
                pg.evaluate("(s) => { for (const k in s) document.documentElement.style.setProperty('--t-safe-' + k, s[k] + 'px'); }", safe[o])

        def lvh(was, to):
            mode = row.get("lvh")
            if not mode:
                return
            px = fx["phone"][was][1] if mode == "lag" else fx["phone"][to][1] + fx["bar"]
            pg.evaluate("(px) => document.documentElement.style.setProperty('--t-lvh', px + 'px')", px)

        def let_go(model):
            if model != "live":
                pg.evaluate("window.__kb.release()")
            if row.get("inner"):
                pg.evaluate("window.__kb.releaseInner()")

        state = {"at": "portrait", "typing": bool(row.get("kb")), "focus": True if row.get("kb") else None, "pressed": None, "typed": []}
        red = []

        def turn(step, hidden=False):
            to, quick, model, release = step["to"], step["quick"], step["vv"], step["release"]
            was = state["at"]
            state["at"] = to
            if hidden:
                pg.evaluate("window.__kb.hide()")
            pg.evaluate("window.__kb.release()")
            if model == "stale":
                pg.evaluate("window.__kb.hold()")
            elif model in held_at:
                pg.evaluate("(h) => window.__kb.holdAt(h)", held_at[model])
            if row.get("inner"):
                pg.evaluate("window.__kb.holdInner()")
            if step["blur"]:
                pg.evaluate("document.activeElement.blur()")
                state["typing"] = False
                state["focus"] = False
            if state["typing"]:
                pg.evaluate("(kb) => window.__kb.quiet(kb)", fx["kb"][to])
            pg.set_viewport_size({"width": fx["phone"][to][0], "height": fx["phone"][to][1]})
            insets(to)
            lvh(was, to)
            if quick:
                pg.wait_for_timeout(fx["quick_ms"])
                return
            if hidden:
                pg.wait_for_timeout(fx["settle_ms"])
                pg.evaluate("window.__kb.show()")
            pg.wait_for_timeout(fx["soon_ms"])
            if release == "soon":
                let_go(model)
            elif release == "late":
                pg.wait_for_timeout(fx["late_ms"] - fx["soon_ms"])
                let_go(model)
            pg.wait_for_timeout(fx["settle_ms"])
            pg.evaluate("Promise.all(document.getAnimations().map(a => a.finished.catch(() => null)))")

        def act(step):
            if step["do"] == "refocus":
                pg.locator(".zr-input").focus()
                if step.get("type"):
                    pg.keyboard.type(step["type"])
                    state["typed"].append(step["type"])
                state.update(focus=True, typing=False, pressed=None)
                pg.wait_for_timeout(step.get("hold_ms", fx["settle_ms"]))
            elif step["do"] == "recover":
                pg.evaluate("window.__kb.release()")
                pg.evaluate("(kb) => window.__kb.open(kb)", fx["kb"][state["at"]])
                state.update(focus=True, typing=True)
                pg.wait_for_timeout(fx["settle_ms"])
            elif step["do"] == "press":
                pg.locator(step["target"]).first.focus()
                state.update(focus=False, typing=False, pressed=step["target"])
                pg.wait_for_timeout(fx["settle_ms"])
            else:
                raise AssertionError("unknown step %s" % step)

        def check(at):
            o = state["at"]
            g = pg.evaluate(GEO)
            g["pressed"] = state["pressed"] is not None and pg.evaluate("(s) => !!document.activeElement && document.activeElement.matches(s)", state["pressed"])
            why = problems(row, o, g, safe[o] if row.get("safe") else none, fx["clear"][o] if row.get("safe") else 0, state)
            line = "%-9s status %g..%g glyph %g input %g..%g shell ..%g body %d vv-h %s kb %s keyboard %s tap %s hit %s active %s draft %s" % (
                at, g["status"]["t"], g["status"]["b"], g["glyph"]["t"], g["input"]["t"], g["input"]["b"], g["shell"]["b"], g["body"], g["vvh"], g["kb"], g["keyboard"], g["tappable"],
                g["hit"], g["active"], "kept" if fx["draft"] in g["draft"] and all(t in g["draft"] for t in state["typed"]) else "LOST %r" % g["draft"])
            print("     " + line + ("   RED: " + "; ".join(why) if why else ""))
            if why:
                red.append((at, why))

        insets("portrait")
        pg.wait_for_timeout(300)
        pg.evaluate(DRAFT, fx["draft"])
        if state["typing"]:
            pg.evaluate("(kb) => window.__kb.follow(kb)", fx["kb"]["portrait"])
        if row.get("first") in held_at:
            pg.evaluate("(h) => window.__kb.holdAt(h)", held_at[row["first"]])
        if row.get("focus"):
            pg.locator(row["focus"]).first.focus()
            if row.get("press_first"):
                pg.locator(row["press_first"]).first.focus()
                state["pressed"] = row["press_first"]
            pg.wait_for_timeout(300)
        if row.get("first"):
            state.update(typing=False, focus=False)
            pg.wait_for_timeout(fx["settle_ms"])
        if row.get("pinch"):
            pg.evaluate("(s) => window.__kb.pinch(s)", row["pinch"])
        print("row  %s %s %s" % (time.strftime("%H:%M:%S"), row["engine"], row["name"]))
        check("portrait")
        for i, step in enumerate(row.get("path", ["landscape", "portrait"])):
            step = step if isinstance(step, dict) else {"to": step.rstrip("~"), "quick": step.endswith("~")}
            if "do" in step:
                act(step)
                check(step["do"])
                continue
            step = dict({"quick": False, "vv": row.get("vv", "live"), "release": row.get("release", "soon"), "blur": False}, **step)
            turn(step, hidden=row.get("hidden"))
            if row.get("lets_go") and not state.get("let_go"):
                state.update(typing=False, focus=False, let_go=True)
            if not step["quick"]:
                check(step["to"] + (" again" if i else ""))
        if row.get("pinch"):
            pg.evaluate("window.__kb.pinch(1)")
            pg.wait_for_timeout(fx["settle_ms"])
            check("unpinched")
        if errors:
            red.append(("page", errors))
            print("     RED: page errors %s" % errors)
        if row.get("known"):
            known = row["known"]
            print("     known break at %s: %s" % (known["at"], known["why"]))
            if not red:
                red = [("all", ["a known break no longer breaks; drop 'known' from the row"])]
            elif [(at, sorted(why)) for at, why in red] == [(known["at"], sorted(known["rules"]))]:
                red = []
        failed += [(row["name"], at, why) for at, why in red]
        left = pages.retire(pg)
        print("     closed %s live at close %s storage %s" % (time.strftime("%H:%M:%S"), left["live"], left["left"]))
    for pages in engines.values():
        pages.close()
        pages.browser.close()

if failed:
    print("rotation: %d steps red" % len(failed))
    for name, at, why in failed:
        print("RED  %s, %s: %s" % (name, at, "; ".join(why) if isinstance(why, list) else why))
    sys.exit(1)
print("rotation: ok")
