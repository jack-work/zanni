'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const strati = require('../assets/strati/strati.js');
const ordine = require('../assets/ordine/ordine.js');

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/strati-edges.json'), 'utf8'));
const same = (a, b) => Math.abs(a - b) < 1e-9;
const within = (v, lo, hi) => v >= lo - 1e-9 && v <= hi + 1e-9;

function side(p, n) {
  const across = within(p.x, n.x, n.x + n.width), down = within(p.y, n.y, n.y + n.height);
  if (across && same(p.y, n.y)) return 'top';
  if (across && same(p.y, n.y + n.height)) return 'bottom';
  if (down && same(p.x, n.x)) return 'left';
  if (down && same(p.x, n.x + n.width)) return 'right';
  return null;
}

function outward(where, p, q) {
  return { top: q.y < p.y, bottom: q.y > p.y, left: q.x < p.x, right: q.x > p.x }[where];
}

function through(s, n) {
  return s.x1 === s.x2
    ? s.x1 > n.x && s.x1 < n.x + n.width && Math.max(s.y1, s.y2) > n.y && Math.min(s.y1, s.y2) < n.y + n.height
    : s.y1 > n.y && s.y1 < n.y + n.height && Math.max(s.x1, s.x2) > n.x && Math.min(s.x1, s.x2) < n.x + n.width;
}

function shareLength(a, b) {
  const av = a.x1 === a.x2, bv = b.x1 === b.x2;
  if (av !== bv) return 0;
  if (av ? !same(a.x1, b.x1) : !same(a.y1, b.y1)) return 0;
  const [a0, a1] = av ? [a.y1, a.y2] : [a.x1, a.x2], [b0, b1] = bv ? [b.y1, b.y2] : [b.x1, b.x2];
  return Math.min(Math.max(a0, a1), Math.max(b0, b1)) - Math.max(Math.min(a0, a1), Math.min(b0, b1));
}

function violations(result, wanted) {
  const byId = new Map(result.nodes.map(n => [n.id, n]));
  const families = new Map((result.families || []).map(f => [f.id, f]));
  const unions = new Map((result.unions || []).map(u => [u.family, u]));
  const found = { shared: [], throughCards: [], offPort: [], unjoined: [], apart: [] };
  const segments = strati.mergeSegments([...result.edges, ...(result.unions || [])]);
  segments.forEach((a, i) => segments.slice(i + 1).forEach(b => {
    if (a.owner !== b.owner && shareLength(a, b) > 0) found.shared.push(`${a.owner} and ${b.owner}`);
  }));
  for (const s of segments) for (const n of result.nodes) if (through(s, n)) found.throughCards.push(`${s.owner} through ${n.id}`);
  for (const e of result.edges) {
    const pts = e.points, first = pts[0], last = pts.at(-1), to = byId.get(e.to);
    const family = e.family && families.get(e.family);
    if (family) {
      if (!same(first.x, family.port.x) || !same(first.y, family.port.y)) found.offPort.push(`${e.family}>${e.to} leaves off the family port`);
      if (!same(last.x, to.x + to.width / 2) || !same(last.y, to.y)) found.offPort.push(`${e.family}>${e.to} lands off ${e.to}'s top centre`);
      if (!(pts.at(-2).y < last.y && same(pts.at(-2).x, last.x))) found.offPort.push(`${e.family}>${e.to} does not come down onto ${e.to}`);
      continue;
    }
    const from = byId.get(e.from), out = side(first, from), into = side(last, to);
    if (!out || !outward(out, first, pts[1])) found.offPort.push(`${e.from}>${e.to} does not leave ${e.from}'s border`);
    if (!into || !outward(into, last, pts.at(-2))) found.offPort.push(`${e.from}>${e.to} does not land on ${e.to}'s border`);
  }
  for (const w of wanted) if (!families.has(w.id)) found.unjoined.push(`${w.id} has no port`);
  for (const f of families.values()) {
    for (const child of f.children) {
      const strokes = result.edges.filter(e => e.family === f.id && e.to === child).length;
      if (strokes !== 1) found.unjoined.push(`${f.id}>${child} has ${strokes} strokes`);
    }
    const partners = f.partners.map(id => byId.get(id)).sort((a, b) => a.x - b.x);
    const union = unions.get(f.id);
    if (partners.length === 2 && !union) found.apart.push(f.id);
    if (union) {
      const [a, b] = union.points, [left, right] = partners;
      if (side(a, left) !== 'right' || side(b, right) !== 'left') found.unjoined.push(`${f.id} marriage line misses a partner`);
      if (!same(f.port.x, (a.x + b.x) / 2) || !same(f.port.y, a.y)) found.unjoined.push(`${f.id} port is off its marriage line`);
    } else if (!f.partners.some(id => side(f.port, byId.get(id)) === 'bottom')) {
      found.offPort.push(`${f.id} port is not on a partner's bottom edge`);
    }
  }
  return found;
}

function run(c) {
  if (c.engine === 'ordine') return ordine.layout(c.model, c.options);
  const options = { ...c.options };
  if (options.maxColumns === 'Infinity') options.maxColumns = Infinity;
  return strati.layout(c.graph, options);
}

for (const c of fixture.cases) assert.deepEqual(violations(run(c), c.graph?.families || []), c.expect, c.name);
console.log(`strati edges: ${fixture.cases.length} graphs, no shared segment, every stroke on its ports`);
