'use strict';
const path = require('node:path');
const [before, after, repsArg, countArg] = process.argv.slice(2);
if (!before || !after) { console.error('usage: node order-ab.js <tree-before> <tree-after> [reps] [graphs]'); process.exit(2); }
const reps = Number(repsArg || 5);
const count = Number(countArg || 600);
const load = root => require(path.join(path.resolve(root), 'assets/strati/strati.js'));
const A = load(before), B = load(after);

function lcg(seed) { let a = seed >>> 0; return n => (a = (a * 1664525 + 1013904223) >>> 0) % n; }
function graph(n, density, seed, shape = {}) {
  const r = lcg(seed);
  const nodes = Array.from({ length: n }, (_, i) => {
    const node = { id: 'n' + i, width: 60 + r(180), height: 30 + r(110) };
    if (shape.bands) node.band = r(shape.bands);
    if (shape.hints && r(2)) node.order = r(n);
    return node;
  });
  const edges = [];
  for (let k = 0; k < n * density; k++) {
    let x = r(n), y = r(n);
    if (x === y && !shape.selfLoops) continue;
    if (!shape.back && x > y) [x, y] = [y, x];
    edges.push({ from: 'n' + x, to: 'n' + y });
    if (shape.multi && r(5) === 0) edges.push({ from: 'n' + x, to: 'n' + y });
  }
  return { nodes, edges };
}
function hierarchy(n, seed) {
  const r = lcg(seed);
  const nodes = Array.from({ length: n }, (_, i) => ({ id: 'n' + i, width: 224, height: 118 }));
  const edges = [];
  for (let i = 1; i < n; i++) edges.push({ from: 'n' + Math.max(0, i - 1 - r(Math.min(i, 6))), to: 'n' + i });
  return { nodes, edges };
}

const SHAPES = [
  {},
  { back: true },
  { back: true, selfLoops: true, multi: true },
  { bands: 3 },
  { bands: 2, back: true },
  { hints: true },
  { hints: true, bands: 3, back: true, selfLoops: true }
];
const ROUTES = [{ routing: 'orthogonal', width: 1200 }, { routing: 'bundled' }, { routing: 'orthogonal', width: 320 }, { routing: 'orthogonal', maxColumns: 3 }];

function run(lib, g, opts) {
  try { return JSON.stringify(lib.layout(g, opts)); } catch (e) { return 'throws ' + e.message; }
}

const differ = [];
const pick = lcg(20261206);
for (let i = 0; i < count; i++) {
  const shape = SHAPES[i % SHAPES.length], route = ROUTES[pick(ROUTES.length)];
  const g = graph(1 + pick(14 + (i % 5 === 0 ? 40 : 0)), 0.5 + pick(25) / 10, 1000 + i, shape);
  const opts = { ...route, allowCycles: Boolean(shape.back || shape.selfLoops) };
  if (run(A, g, opts) !== run(B, g, opts)) differ.push({ graph: i, shape, opts });
}

const cases = [
  ['hierarchy 30, w1160', hierarchy(30, 1), { width: 1160 }],
  ['hierarchy 120, w1160', hierarchy(120, 2), { width: 1160 }],
  ['random 50 e=1.4n', graph(50, 1.4, 3), { width: 1200 }],
  ['random 100 e=1.4n', graph(100, 1.4, 4), { width: 1200 }],
  ['random 200 e=1.4n', graph(200, 1.4, 5), { width: 1200 }],
  ['random 200 e=1.4n bundled', graph(200, 1.4, 5), { routing: 'bundled' }],
  ['random 60 e=2.5n one column', graph(60, 2.5, 6), { width: 320 }],
  ['random 80 back edges, bands, hints', graph(80, 1.6, 7, { back: true, bands: 3, hints: true, selfLoops: true }), { width: 1200, allowCycles: true }]
];
const rows = [];
for (const [name, g, opts] of cases) {
  const ta = [], tb = [];
  let same = true;
  for (let i = 0; i < reps; i++) {
    let t0 = process.hrtime.bigint(); const ra = run(A, g, opts); ta.push(Number(process.hrtime.bigint() - t0) / 1e6);
    t0 = process.hrtime.bigint(); const rb = run(B, g, opts); tb.push(Number(process.hrtime.bigint() - t0) / 1e6);
    if (i === 0) same = ra === rb;
  }
  if (!same) differ.push({ case: name });
  rows.push({ case: name, before_ms: +Math.min(...ta).toFixed(1), after_ms: +Math.min(...tb).toFixed(1), speedup: +(Math.min(...ta) / Math.min(...tb)).toFixed(1), identical_output: same });
}
console.table(rows);
console.log(count + ' seeded graphs, ' + differ.length + ' differ');
if (differ.length) { console.error(JSON.stringify(differ.slice(0, 10))); process.exitCode = 1; }
