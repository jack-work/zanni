import atexit
import base64
import functools
import hashlib
import http.server
import json
import os
import sys
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from figchat_kit import Endpoint, reusing, settle  # noqa: E402

site = os.path.realpath(sys.argv[1])
fixture = json.loads(Path(sys.argv[2]).read_text())
library = os.path.realpath(sys.argv[3]) if len(sys.argv) > 3 else None
paths = json.loads((Path(library) / 'manifest.json').read_text())['paths'] if library else {'react': None, 'runtime': None}
imports = json.dumps({'imports': {
    'react': f'/zanni/{paths["runtime"]}/react.js',
    'react/jsx-runtime': f'/zanni/{paths["runtime"]}/jsx-runtime.js',
    'react-dom': f'/zanni/{paths["runtime"]}/react-dom-client.js',
    'react-dom/client': f'/zanni/{paths["runtime"]}/react-dom-client.js',
    'figaro-forms/glyphs': f'/zanni/{paths["runtime"]}/figaro-forms-glyphs.js',
    'zanni-react': f'/zanni/{paths["react"]}/index.js',
}})
import_hash = base64.b64encode(hashlib.sha256(imports.encode()).digest()).decode()
policy = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; media-src 'self' blob:; connect-src 'self'; manifest-src 'self'; base-uri 'none'"
library_policy = policy.replace("script-src 'self'", f"script-src 'self' 'sha256-{import_hash}'")

class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        path = self.path.split('?')[0]
        if library and path == '/library.html':
            return self.send_body(library_page(), 'text/html')
        if library and path == '/library.js':
            return self.send_body(library_script(), 'text/javascript')
        if library and path.startswith('/zanni/'):
            full = os.path.realpath(os.path.join(library, path[len('/zanni/'):]))
            if not full.startswith(library + os.sep) or not os.path.isfile(full):
                self.send_error(404)
                return
            kind = {'.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2'}
            return self.send_body(Path(full).read_bytes(), kind.get(Path(full).suffix, 'application/octet-stream'))
        return super().do_GET()

    def send_body(self, body, kind):
        if isinstance(body, str):
            body = body.encode()
        self.send_response(200)
        self.send_header('Content-Type', kind)
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        csp = library_policy if self.path.startswith('/library.html') else policy
        self.send_header('Content-Security-Policy', csp)
        super().end_headers()


def library_page():
    return f"""<!doctype html><html><head><meta charset=utf-8>
<link rel=stylesheet href=/zanni/{paths["react"]}/index.css>
<script type=importmap>{imports}</script>
<script type=module src=/library.js></script></head><body><main id=root></main></body></html>"""


def library_script():
    return ('import { createElement as h } from "react";\n'
            'import { createRoot } from "react-dom/client";\n'
            'import { ProseView } from "zanni-react";\n'
            f'const rows = {json.dumps(fixture)};\n'
            'createRoot(document.getElementById("root")).render(rows.map((row, i) => h(ProseView, {'
            'key: row.name, item: { key: row.name, kind: "prose", node: i, text: row.source, settled: true },'
            'turn: 1, speaking: false, spokenChars: undefined })));\n')

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=site))
threading.Thread(target=server.serve_forever, daemon=True).start()
endpoint = Endpoint(site, 12)
atexit.register(endpoint.stop)
url = endpoint.url + '?formula-demo=1'
expected = sum(row['math'] for row in fixture)
boxed = sum(row['source'].count('\\boxed') for row in fixture if row['math'])
results = []
assert 'math-katex' not in Path(site, 'index.html').read_text(), 'the first page does not preload the math chunk'


def rests(page):
    """The page comes to rest and stays there: with no gateway fig dials again and again, and its row ends clean only when read between two dials."""
    if page.evaluate('!window.__leakNow'):
        return
    settle(page)
    seen = []
    for _ in range(20):
        live = page.evaluate('window.__leakNow()')
        seen.append(live['timeouts'] + live['intervals'] + live['frames'])
        page.wait_for_timeout(50)
    assert not any(seen), ('the page does not stay at rest, live timers and frames per sample', seen, page.evaluate('window.__leakSites()'))


def library_check(browser, engine):
    page = browser.new_page(viewport={'width': 390, 'height': 844})
    page.add_init_script("document.addEventListener('securitypolicyviolation', e => (window.cspErrors ??= []).push(e.violatedDirective))")
    failed = []
    page.on('requestfailed', lambda r: failed.append(r.url))
    page.goto(f'http://127.0.0.1:{server.server_port}/library.html')
    page.wait_for_selector('math')
    page.evaluate('document.fonts.ready')
    got = page.evaluate("""() => ({
        math: document.querySelectorAll('math').length,
        csp: window.cspErrors ?? [],
        loaded: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family),
        page: document.documentElement.scrollWidth,
        ops: [...document.querySelectorAll('.nodi-math-display mo.nodi-math-op')].map(n => { const r = n.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }),
    })""")
    assert got['math'] == expected and got['csp'] == [] and failed == [], (got, failed)
    assert any('KaTeX' in family for family in got['loaded']), got
    assert got['page'] <= 390, got
    assert len(got['ops']) >= 2 and all(w >= 8 and h >= 10 for w, h in got['ops']), got['ops']
    page.close()
    return {'engine': engine, 'library': paths['react'], 'math': got['math'], 'fonts': sorted(set(got['loaded']))}


with sync_playwright() as p:
    for engine in ('chromium', 'webkit'):
        browser = reusing(getattr(p, engine).launch())
        for width in (390, 1280):
            for scheme in ('dark', 'light'):
                page = browser.new_page(viewport={'width': width, 'height': 844}, color_scheme=scheme)
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                requested = []
                page.on('request', lambda r: requested.append(r.url))
                page.add_init_script("document.addEventListener('securitypolicyviolation', e => (window.cspErrors ??= []).push(e.violatedDirective))")
                page.goto(url + '&scheme=' + scheme)
                page.wait_for_selector('math')
                page.evaluate('document.fonts.ready')
                got = page.evaluate("""() => ({
                    math: document.querySelectorAll('math').length,
                    inlineStyles: document.querySelectorAll('.nodi-math [style]').length,
                    viewport: innerWidth,
                    page: document.documentElement.scrollWidth,
                    boxes: [...document.querySelectorAll('mrow[notation=box]')].map(n => getComputedStyle(n).borderTopWidth),
                    displays: [...document.querySelectorAll('.nodi-math-scroll')].map(n => ({width:n.clientWidth, scroll:n.scrollWidth})),
                    inlineWide: [...document.querySelectorAll('.nodi-math:not(.nodi-math-display, .nodi-math-source)')].map(n => n.getBoundingClientRect().right).filter(r => r > innerWidth + 1),
                    inlineFocus: [...document.querySelectorAll('.nodi-math:not(.nodi-math-display, .nodi-math-source)')].map(n => [n.scrollWidth > n.clientWidth + 1, n.tabIndex === 0]),
                    csp: window.cspErrors ?? [],
                    annotations: [...document.querySelectorAll('math annotation')].map(n => n.textContent),
                    loaded: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family),
                    ops: [...document.querySelectorAll('.nodi-math-display mo.nodi-math-op')].map(n => { const r = n.getBoundingClientRect(); return [n.textContent, Math.round(r.width), Math.round(r.height)]; }),
                    fonts: [...document.styleSheets].flatMap(s => {try{return [...s.cssRules].filter(r=>r.type===5).map(r=>r.style.src)}catch{return []}})
                })""")
                assert got['math'] == expected, got
                assert got['page'] <= got['viewport'], got
                assert got['inlineWide'] == [], ('an inline formula runs past the viewport', got['inlineWide'])
                assert all(w == f for w, f in got['inlineFocus']), ('only an overflowing inline formula is a tab stop', got['inlineFocus'])
                if width == 390:
                    assert any(w for w, _ in got['inlineFocus']), 'the wide inline row overflows at 390'
                assert got['inlineStyles'] == 0 and got['csp'] == [] and errors == [], (got, errors)
                assert got['boxes'] == ['1px'] * boxed, ('one 1px border per boxed formula', got['boxes'])
                assert len(got['annotations']) == expected, got
                assert all('data:' not in font for font in got['fonts']), got
                assert any('KaTeX' in family for family in got['loaded']), got
                assert len(got['ops']) >= 2 and all(w >= 8 and h >= 10 for _, w, h in got['ops']), got['ops']
                assert any('math-katex' in u for u in requested), 'the math chunk loads once math is on the page'
                if width == 390:
                    assert any(d['scroll'] > d['width'] for d in got['displays']), got
                if os.environ.get('FORMULA_SHOTS'):
                    out = Path(os.environ['FORMULA_SHOTS'])
                    out.mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=str(out / f'{engine}-{width}-{scheme}.png'), full_page=True)
                results.append({'engine': engine, 'width': width, 'scheme': scheme, 'math': got['math']})
                rests(page)
                page.close()
        if library:
            results.append(library_check(browser, engine))
        browser.close()
server.shutdown()
print(json.dumps(results))
print('formula browser: ok')
