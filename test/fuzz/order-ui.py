import json, os, subprocess, sys, itertools
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
PAGE = 'file://' + os.path.join(ROOT, 'examples', 'ordine.html')
OUT = sys.argv[1] if len(sys.argv) > 1 else ''
SIZES = [(320, 640), (390, 844), (1280, 800)]
findings = {}


def note(kind, **detail):
    if kind in findings:
        findings[kind]['count'] += 1
    else:
        findings[kind] = {'kind': kind, 'count': 1, **detail}


def snapshots(count):
    out = subprocess.run(['node', os.path.join(HERE, 'order.js'), '--dump', str(count), '--seed', '3'], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


FOCUS_PROBE = """() => {
  const a = document.activeElement, v = document.querySelector('.ordine-viewport');
  if (!a || a === document.body) return null;
  const r = a.getBoundingClientRect(), vr = v.getBoundingClientRect();
  return { tag: a.tagName, cls: a.className, scrollLeft: v.scrollLeft, scrollTop: v.scrollTop,
    inViewport: v.contains(a) ? (r.right > vr.left && r.left < vr.right && r.bottom > vr.top && r.top < vr.bottom) : null,
    visible: r.width > 0 && r.height > 0 };
}"""

OVERFLOW_PROBE = """() => {
  const d = document.documentElement;
  const bad = [];
  for (const n of document.querySelectorAll('.ordine-details, .ordine-owners, .ordine-mast, .ordine-bar, .ordine-head, .ordine-owner')) {
    if (n.hidden || !n.getClientRects().length) continue;
    if (n.scrollWidth > n.clientWidth + 1) bad.push(n.className.split(' ')[0] + ':' + n.scrollWidth + '>' + n.clientWidth);
  }
  return { page: d.scrollWidth - d.clientWidth, bad };
}"""

TARGET_PROBE = """() => {
  const out = [];
  for (const n of document.querySelectorAll('.ordine button, .ordine input, .ordine [tabindex="0"]')) {
    if (n.hidden || n.closest('[hidden]')) continue;
    const r = n.getBoundingClientRect();
    if (!r.width) continue;
    if (r.width < 24 || r.height < 24) out.push({ cls: String(n.className).split(' ').slice(0, 2).join('.'), w: Math.round(r.width), h: Math.round(r.height), text: (n.textContent || '').trim().slice(0, 24) });
  }
  return out;
}"""

NAME_PROBE = """() => {
  const out = [];
  for (const n of document.querySelectorAll('.ordine button, .ordine input')) {
    if (n.hidden || n.closest('[hidden]')) continue;
    const name = (n.getAttribute('aria-label') || n.textContent || n.placeholder || '').trim();
    if (!name) out.push(String(n.className));
  }
  return out;
}"""

CLIP_PROBE = """() => {
  const out = [];
  for (const n of document.querySelectorAll('.ordine-node')) {
    const r = n.getBoundingClientRect();
    if (!r.width) continue;
    if (n.scrollHeight > n.clientHeight + 1) out.push({ role: n.dataset.role || n.dataset.item, h: n.clientHeight, need: n.scrollHeight });
  }
  return out;
}"""

CONTRAST_PROBE = """() => {
  function parse(c) { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; }
  function lum(c) { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(c.r) + .7152 * f(c.g) + .0722 * f(c.b); }
  function bg(n) { for (let e = n; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > .5) return c; } return { r: 255, g: 255, b: 255, a: 1 }; }
  const out = [];
  const walker = document.createTreeWalker(document.querySelector('.ordine'), NodeFilter.SHOW_TEXT);
  const seen = new Set();
  while (walker.nextNode()) {
    const t = walker.currentNode, e = t.parentElement;
    if (!t.textContent.trim() || seen.has(e) || e.closest('[hidden]') || !e.getClientRects().length) continue;
    seen.add(e);
    const cs = getComputedStyle(e), fg = parse(cs.color), b = bg(e);
    if (!fg || cs.opacity === '0') continue;
    const a = lum(fg), c = lum(b), ratio = (Math.max(a, c) + .05) / (Math.min(a, c) + .05);
    const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight) >= 700, large = size >= 24 || (size >= 18.66 && bold);
    if (ratio < (large ? 3 : 4.5)) out.push({ cls: String(e.className).split(' ')[0], tag: e.tagName, ratio: +ratio.toFixed(2), size, text: t.textContent.trim().slice(0, 20) });
  }
  return out;
}"""


def probe_state(page, label, size, scheme):
    w = size[0]
    o = page.evaluate(OVERFLOW_PROBE)
    if o['page'] > 0:
        note('ui:page-horizontal-overflow', where=label, size=size, scheme=scheme, px=o['page'])
    for b in o['bad']:
        note('ui:panel-content-overflow:' + b.split(':')[0], where=label, size=size, scheme=scheme, detail=b)
    for n in page.evaluate(NAME_PROBE):
        note('ui:control-without-name:' + n, where=label, size=size)
    small = page.evaluate(TARGET_PROBE)
    for s in small:
        note('ui:target-under-24px:' + s['cls'], where=label, size=size, example=s)
    clip = page.evaluate(CLIP_PROBE)
    for c in clip:
        note('ui:node-content-clipped:' + str(c['role']).split('-')[0], where=label, size=size, example=c)
    for c in page.evaluate(CONTRAST_PROBE):
        note('ui:contrast-' + scheme + ':' + c['cls'], where=label, size=size, example=c)


def run():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for size in SIZES:
            for scheme in ('light', 'dark'):
                ctx = browser.new_context(viewport={'width': size[0], 'height': size[1]}, has_touch=size[0] < 600, is_mobile=size[0] < 600)
                page = ctx.new_page()
                errors = []
                page.on('pageerror', lambda e, errors=errors: errors.append(str(e)))
                page.on('console', lambda m, errors=errors: errors.append(m.text) if m.type == 'error' else None)
                page.goto(PAGE)
                page.wait_for_selector('.ordine-shell:not([hidden])')
                if scheme == 'dark':
                    page.click('#scheme')
                tag = '%dx%d %s' % (size[0], size[1], scheme)
                probe_state(page, 'initial', size, scheme)
                tabs = page.locator('.ordine-tabs button')
                for view in ('Command map', 'Who owns what'):
                    page.get_by_role('button', name=view).click()
                    probe_state(page, 'view ' + view, size, scheme)
                    picks = page.locator('.ordine-pick:visible')
                    count = min(picks.count(), 6)
                    for i in range(count):
                        try:
                            picks.nth(i).click(timeout=3000)
                        except Exception as e:
                            note('ui:pick-not-clickable', where=tag + ' ' + view, error=str(e)[:200])
                            continue
                        probe_state(page, 'selected %d in %s' % (i, view), size, scheme)
                        fold = page.locator('.ordine-fold:visible')
                        if view == 'Command map' and fold.count():
                            try:
                                fold.first.click(timeout=3000)
                                probe_state(page, 'expanded', size, scheme)
                                hb = page.get_by_role('button', name='Handoffs')
                                if hb.is_enabled():
                                    hb.click()
                                    paths = page.locator('.ordine-handoff').count()
                                    if paths == 0:
                                        note('ui:handoffs-toggle-draws-nothing', where=tag)
                                    hb.click()
                            except Exception as e:
                                note('ui:fold-or-handoff-fail', where=tag, error=str(e)[:200])
                page.get_by_role('button', name='Command map').click()
                for _ in range(14):
                    page.get_by_role('button', name='Zoom in').click()
                z = page.locator('.ordine-zoom').inner_text()
                if z != '200%':
                    note('ui:zoom-ceiling', where=tag, label=z)
                for _ in range(40):
                    page.get_by_role('button', name='Zoom out').click()
                z = page.locator('.ordine-zoom').inner_text()
                if z != '20%':
                    note('ui:zoom-floor', where=tag, label=z)
                page.get_by_role('button', name='Fit').click()
                box = page.locator('.ordine-viewport').bounding_box()
                if box:
                    page.mouse.move(box['x'] + 5, box['y'] + 5)
                    page.mouse.down(); page.mouse.move(box['x'] + 5000, box['y'] + 5000, steps=4); page.mouse.up()
                    sc = page.locator('.ordine-scene').bounding_box()
                    if sc and (sc['x'] > box['x'] + box['width'] + 1000 or sc['y'] > box['y'] + box['height'] + 1000):
                        note('ui:pan-unbounded-loses-chart', where=tag, scene=sc)
                    page.get_by_role('button', name='Fit').click()
                page.keyboard.press('Escape')
                page.click('#resync'); page.click('#resync')
                page.focus('.ordine-search, .ordine-find input') if False else None
                page.locator('.ordine-find input').focus()
                for _ in range(60):
                    page.keyboard.press('Tab')
                    page.wait_for_timeout(50)
                    f = page.evaluate(FOCUS_PROBE)
                    if not f:
                        continue
                    if f['scrollLeft'] or f['scrollTop']:
                        note('ui:focus-scrolls-the-clipped-viewport', where=tag, probe=f)
                    if f['inViewport'] is False:
                        note('ui:focus-lands-offscreen', where=tag, probe=f)
                for e in errors:
                    note('ui:console-error:' + e[:80], where=tag)
                ctx.close()
        browser.close()


def fuzz_mount():
    snaps = snapshots(16)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for size in SIZES:
            ctx = browser.new_context(viewport={'width': size[0], 'height': size[1]})
            page = ctx.new_page()
            errors = []
            page.on('pageerror', lambda e, errors=errors: errors.append(str(e)))
            page.goto(PAGE)
            page.wait_for_selector('.ordine-shell:not([hidden])')
            result = page.evaluate("""async (snaps) => {
              const out = [];
              const host = document.createElement('div'); document.body.append(host);
              const view = ordine.mount(host, { title: 'fuzz' });
              const wait = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
              let i = 0;
              for (const snap of snaps) {
                i++;
                let model;
                try { model = ordine.fromForms(snap, { uiOwner: '@lead0', deploymentOwner: '@lead1' }); } catch (e) { out.push({ i, fail: 'fromForms ' + e.message }); continue; }
                try { view.update({ status: 'current', model }); } catch (e) { out.push({ i, fail: 'update ' + e.message }); continue; }
                await wait();
                const leads = model.roles.filter(r => r.manager === model.root).map(r => r.id);
                for (const id of leads.slice(0, 5)) {
                  try { view.select(id); view.expand(id); } catch (e) { out.push({ i, fail: 'expand ' + id + ' ' + e.message }); }
                  await wait();
                  const sc = host.querySelector('.ordine-scene');
                  const cards = [...host.querySelectorAll('.ordine-node')];
                  const box = sc.getBoundingClientRect();
                  const sw = parseFloat(sc.style.width), sh = parseFloat(sc.style.height);
                  for (const c of cards) {
                    const l = parseFloat(c.style.left), t = parseFloat(c.style.top), w = parseFloat(c.style.width), h = parseFloat(c.style.height);
                    if (l < 0 || t < 0 || l + w > sw || t + h > sh) out.push({ i, fail: 'card off scene ' + (c.dataset.role || c.dataset.item) });
                    if (c.scrollHeight > c.clientHeight + 1) out.push({ i, fail: 'card clipped ' + (c.dataset.role || c.dataset.item) + ' ' + c.scrollHeight + '>' + c.clientHeight });
                  }
                  const seen = new Set(); for (const c of cards) { const k = c.dataset.role || c.dataset.item; if (seen.has(k)) out.push({ i, fail: 'dup card ' + k }); seen.add(k); }
                }
                view.select(null); view.expand(null);
                view.show('owners'); await wait(); view.show('map'); await wait();
                const search = host.querySelector('.ordine-find input');
                for (const q of ['lane', 'zzzz', '  ', '<b>', 'a b c']) { search.value = q; search.dispatchEvent(new Event('input')); }
                search.value = ''; search.dispatchEvent(new Event('input'));
              }
              view.detach();
              return out;
            }""", snaps)
            for r in result:
                note('ui-fuzz:' + r['fail'].split(' ')[0] + ' ' + r['fail'].split(' ')[1] if ' ' in r['fail'] else 'ui-fuzz:' + r['fail'], where=size, example=r)
            for e in errors:
                note('ui-fuzz:pageerror:' + e[:80], where=size)
            ctx.close()
        browser.close()


run()
fuzz_mount()
rows = sorted(findings.values(), key=lambda f: f['kind'])
text = json.dumps({'findings': rows}, indent=1)
if OUT:
    open(OUT, 'w').write(text + '\n')
else:
    print(text)
print(len(rows), 'distinct UI findings', file=sys.stderr)
