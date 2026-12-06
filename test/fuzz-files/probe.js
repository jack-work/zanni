(() => {
  const vw = document.documentElement.clientWidth;
  const out = { vw, scrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth, overflow: [], contrast: [], links: [], h1: null, focus: null };
  const rectOf = (e) => e.getBoundingClientRect();
  for (const e of document.querySelectorAll('main, main *')) {
    const r = rectOf(e);
    if (r.width && (r.right > vw + 0.5 || r.left < -0.5)) {
      out.overflow.push({ tag: e.tagName.toLowerCase(), cls: e.className && e.className.baseVal === undefined ? String(e.className) : '', text: (e.textContent || '').trim().slice(0, 40), left: Math.round(r.left), right: Math.round(r.right) });
      if (out.overflow.length > 8) break;
    }
  }
  const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const canvas = document.createElement('canvas').getContext('2d');
  const resolve = (v) => { canvas.fillStyle = '#000'; canvas.fillStyle = v; const s = canvas.fillStyle; if (s[0] === '#') { const n = parseInt(s.slice(1), 16); return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 }; } return parse(s); };
  const back = (e) => {
    const layers = [];
    for (let n = e; n; n = n.parentElement) {
      const bg = getComputedStyle(n).backgroundColor;
      const c = bg && bg !== 'transparent' ? resolve(bg) : null;
      if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; }
    }
    let base = { r: 255, g: 255, b: 255, a: 1 };
    const cs = getComputedStyle(document.documentElement).colorScheme;
    if (document.documentElement.dataset.scheme === 'dark' || (matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.scheme !== 'light')) base = { r: 0, g: 0, b: 0, a: 1 };
    let c = base;
    for (let i = layers.length - 1; i >= 0; i--) c = over(layers[i], c);
    return c;
  };
  const seen = new Set();
  for (const e of document.querySelectorAll('main *')) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (e.closest('[aria-hidden=true]')) continue;
    const cs = getComputedStyle(e);
    const fg0 = resolve(cs.color);
    if (!fg0) continue;
    const bg = back(e);
    const fg = over({ ...fg0, a: fg0.a * (parseFloat(cs.opacity) || 1) }, bg);
    const size = parseFloat(cs.fontSize);
    const bold = parseInt(cs.fontWeight, 10) >= 700;
    const large = size >= 24 || (size >= 18.66 && bold);
    const need = large ? 3 : 4.5;
    const r = ratio(fg, bg);
    const key = e.tagName + '.' + e.className + '|' + cs.color + '|' + Math.round(r * 100);
    if (r < need && !seen.has(key)) { seen.add(key); out.contrast.push({ tag: e.tagName.toLowerCase(), cls: String(e.className), ratio: Math.round(r * 100) / 100, need, size, text: e.textContent.trim().slice(0, 30) }); }
  }
  for (const a of document.querySelectorAll('tbody td.name a')) {
    const u = new URL(a.getAttribute('href'), location.href);
    out.links.push({ text: a.textContent, href: a.getAttribute('href'), path: u.pathname, search: u.search, hash: u.hash, dir: a.classList.contains('dir') });
  }
  const h1 = document.querySelector('h1');
  if (h1) { const r = rectOf(h1); out.h1 = { right: Math.round(r.right), width: Math.round(r.width), scrollWidth: h1.scrollWidth, clientWidth: h1.clientWidth }; }
  out.crumbs = [...document.querySelectorAll('.crumbs > a, .crumbs > .here')].map((e) => { const r = e.getClientRects()[0] || e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; });
  out.announcedDecor = [...document.querySelectorAll('.glyph, .sep')].filter((e) => !e.closest('[aria-hidden=true]')).length;
  const up = document.querySelector('tbody tr:first-child td.name a.dir');
  out.upName = up && up.textContent.trim() === '..' ? (up.getAttribute('aria-label') || '..') : null;
  out.rows = document.querySelectorAll('tbody tr').length;
  const sheet = document.querySelector('.sheet');
  out.tableWidth = sheet ? Math.round(rectOf(sheet).width) : 0;
  out.docHeight = document.documentElement.scrollHeight;
  return out;
})()
