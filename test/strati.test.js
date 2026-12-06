'use strict';
const assert = require('node:assert/strict');
const strati = require('../assets/strati/strati.js');
const ordine = require('../assets/ordine/ordine.js');

function hits(p, q, n) {
  return p.x === q.x
    ? p.x > n.x && p.x < n.x + n.width && Math.max(p.y, q.y) > n.y && Math.min(p.y, q.y) < n.y + n.height
    : p.y > n.y && p.y < n.y + n.height && Math.max(p.x, q.x) > n.x && Math.min(p.x, q.x) < n.x + n.width;
}

function validateOrthogonal(result, width) {
  const byId = new Map(result.nodes.map(n => [n.id, n]));
  for (const n of result.nodes) {
    assert.ok(n.x >= 0 && n.x + n.width <= width, `outside width: ${n.id}`);
    assert.ok(n.y >= 0 && n.y + n.height <= result.height, `outside height: ${n.id}`);
    for (const b of result.nodes) {
      if (n.id >= b.id) continue;
      assert.ok(!(n.x < b.x + b.width && n.x + n.width > b.x && n.y < b.y + b.height && n.y + n.height > b.y), `overlap: ${n.id}/${b.id}`);
    }
  }
  for (const e of result.edges) {
    const a = byId.get(e.from), b = byId.get(e.to);
    assert.ok(a.rank < b.rank && a.y + a.height < b.y);
    assert.equal(e.points[0].y, a.y + a.height);
    assert.equal(e.points.at(-1).y, b.y);
    for (let i = 1; i < e.points.length; i++) {
      const p = e.points[i - 1], q = e.points[i];
      assert.ok(p.x === q.x || p.y === q.y, 'nonorthogonal segment');
      assert.ok(q.y >= p.y, 'upward authority edge');
      assert.ok(p.x >= 0 && p.x <= width && q.x >= 0 && q.x <= width);
      for (const n of result.nodes) {
        assert.ok(!hits(p, q, n), `edge ${e.from}/${e.to} passes through ${n.id}`);
      }
    }
  }
  assert.ok(result.metrics.crossingsAfter <= result.metrics.crossingsBefore);
}

const crossing = {
  nodes: ['p', 'q', 'r', 's'].map(id => ({ id, width: 100, height: 60 })),
  edges: [{ from: 'p', to: 's' }, { from: 'q', to: 'r' }]
};
const reduced = strati.layout(crossing, { width: 700 });
assert.equal(reduced.metrics.crossingsBefore, 1);
assert.equal(reduced.metrics.crossingsAfter, 0);
assert.deepEqual(reduced, strati.layout(crossing, { width: 700 }));
validateOrthogonal(reduced, 700);

assert.throws(() => strati.layout({
  nodes: [{ id: 'a', width: 100, height: 50 }, { id: 'b', width: 100, height: 50 }],
  edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }]
}), /cycle/);
assert.throws(() => strati.layout(crossing, { width: 120 }), /Width budget/);
assert.throws(() => strati.layout({ nodes: crossing.nodes, edges: [{ from: 'missing', to: 'p' }] }), /endpoint/);
assert.deepEqual(strati.layout({ nodes: [], edges: [] }).nodes, []);

let seed = 713;
const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
for (let run = 0; run < 24; run++) {
  const count = 12 + Math.floor(random() * 35);
  const graph = {
    nodes: Array.from({ length: count }, (_, i) => ({ id: `n${i}`, width: 180 + Math.floor(random() * 50), height: 65 + Math.floor(random() * 40) })),
    edges: []
  };
  for (let i = 1; i < count; i++) graph.edges.push({ from: `n${Math.floor(random() * i)}`, to: `n${i}` });
  const original = JSON.stringify(graph);
  Object.freeze(graph.nodes);
  Object.freeze(graph.edges);
  for (const width of [320, 620, 900, 1200]) {
    const result = strati.layout(graph, { width });
    validateOrthogonal(result, width);
    assert.equal(JSON.stringify(graph), original);
    assert.deepEqual(result, strati.layout(graph, { width }));
    assert.ok(result.metrics.columns <= 4);
  }
}

const bandedCyclic = {
  nodes: [
    { id: 'ingest', width: 160, height: 48, band: 0 },
    { id: 'store', width: 160, height: 48, band: 0 },
    { id: 'router', width: 160, height: 48, band: 1 },
    { id: 'worker', width: 160, height: 48, band: 1 },
    { id: 'view', width: 160, height: 48, band: 2 }
  ],
  edges: [
    { from: 'ingest', to: 'store' },
    { from: 'ingest', to: 'view' },
    { from: 'store', to: 'router' },
    { from: 'router', to: 'worker' },
    { from: 'worker', to: 'router' },
    { from: 'worker', to: 'view' }
  ]
};
const bundled = strati.layout(bandedCyclic, { routing: 'bundled', allowCycles: true });
assert.equal(bundled.metrics.reversedEdges, 1);
assert.ok(bundled.metrics.dummyCount >= 2);
for (const e of bundled.edges) {
  assert.ok(typeof e.d === 'string' && e.d.startsWith('M') && e.d.includes(' C'));
  assert.ok(Array.isArray(e.waypoints) && e.waypoints.length >= 2);
}
const longEdge = bundled.edges.find(e => e.from === 'ingest' && e.to === 'view');
assert.ok(longEdge.waypoints.length >= 4);
assert.ok(longEdge.skippedLayers >= 2);

const cyclicOrtho = strati.layout(bandedCyclic, { routing: 'orthogonal', allowCycles: true, width: 960 });
assert.equal(cyclicOrtho.metrics.reversedEdges, 1);
for (const e of cyclicOrtho.edges) {
  for (let i = 1; i < e.points.length; i++) {
    const p = e.points[i - 1], q = e.points[i];
    assert.ok(p.x === q.x || p.y === q.y);
    for (const n of cyclicOrtho.nodes) assert.ok(!hits(p, q, n));
  }
}

const secondary = strati.routeOrthogonal(reduced, { from: 's', to: 'q' });
assert.ok(secondary);
for (let i = 1; i < secondary.points.length; i++) {
  const p = secondary.points[i - 1], q = secondary.points[i];
  assert.ok(p.x === q.x || p.y === q.y);
  for (const n of reduced.nodes) assert.ok(!hits(p, q, n));
}

const formsSnapshot = {
  root: '@king',
  forms: [
    { id: '@king', handle: '@quartz-heron', parent: 'null', target_aria: 'aria-king', state: { 'role-name': 'King of Malta', charter: 'Seat of spain. Governs releases.', system: { apiKey: 'secret-never-copy' }, handoff: '/private/path' } },
    { id: '@coord', handle: '@ember-willow', parent: '@king', target_aria: 'aria-king', state: { name: 'Coordinador de Malta', charter: 'Deploy queue.' } },
    { id: '@eng', handle: '@mellow-sparrow', parent: '@king', target_aria: 'aria-eng', state: { 'role-name': 'Falcon Engineer', charter: 'Builds and releases figaro.' } },
    { id: '@arq', handle: '@cobalt-meadow', parent: '@eng', target_aria: 'aria-eng', state: { 'role-name': 'El Alcalde', lifecycle: { status: 'routing-alias' }, charter: 'Modular runtime plan.' } },
    { id: '@arch', handle: '@saffron-kettle', parent: '@eng', target_aria: '', state: { 'role-name': 'El Albanil', lifecycle: { status: 'inactive' }, charter: 'Scratch review docs.' } },
    { id: '@zanni', handle: '@copper-lantern', parent: '@king', target_aria: 'aria-zanni', state: { 'role-name': 'Il Pittore', charter: 'Shared visual components.' } },
    { id: '@zap', handle: '@velvet-anchor', parent: '@king', target_aria: 'aria-zap', state: { 'role-name': 'El Barquero', charter: 'Spain executor.' } }
  ],
  topology: {
    'aria-w1': 'aria-eng',
    'aria-w2': 'aria-w1'
  },
  arias: [
    { id: 'aria-king', handle: 'quartz-pelican', state: 'active', mantra: 'King of Malta: central command' },
    { id: 'aria-eng', handle: 'amber-compass', state: 'active', mantra: 'Falcon Engineer: issues' },
    { id: 'aria-zanni', handle: 'juniper-bobbin', state: 'active', mantra: 'Pittore: ship board & strati' },
    { id: 'aria-zap', handle: 'maple-ferry', state: 'dormant', mantra: 'El Barquero: merges' },
    { id: 'aria-w1', handle: 'pebble-orchard', state: 'dormant', mantra: 'Pager topology views' },
    { id: 'aria-w2', handle: 'tidal-mulberry', state: 'active', mantra: 'Layer carve trace' },
    { id: 'aria-old', handle: 'sorrel-quiver', state: 'dormant', mantra: 'SUCCEEDED: old holder', parent: 'aria-eng' }
  ]
};

const projected = ordine.fromForms(formsSnapshot, { uiOwner: '@copper-lantern', deploymentOwner: '@velvet-anchor' });
assert.equal(projected.root, '@king');
assert.deepEqual(projected.roles.map(r => r.id), ['@king', '@zap', '@eng', '@zanni'], 'siblings read in title order whatever order the feed lists them');
assert.ok(!JSON.stringify(projected).includes('secret-never-copy'));
assert.ok(!JSON.stringify(projected).includes('/private/path'));
assert.equal(projected.workers.length, 2);
assert.ok(projected.communications.some(c => c.from === '@eng' && c.to === '@zanni' && c.kind === 'ui'));
assert.ok(projected.communications.some(c => c.from === '@zanni' && c.to === '@zap' && c.kind === 'deployment'));
assert.deepEqual(ordine.layout(projected).nodes.map(n => n.id), ['@king', '@zap', '@eng', '@zanni']);

const allForms = ordine.fromForms(formsSnapshot, { includeInactive: true });
assert.ok(allForms.roles.some(r => r.id === '@arch'));
assert.ok(!ordine.layout(allForms).nodes.some(n => n.id === '@arch'), 'the overview keeps to the root and its leads');
assert.equal(ordine.layout(allForms, { expanded: '@eng' }).nodes.find(n => n.id === '@arch').kind, 'staff');

const laned = ordine.fromForms({ root: '@king', forms: [
  { id: '@king', parent: null, target_aria: 'a', state: { name: 'King' } },
  { id: '@rel', parent: '@king', target_aria: 'b', state: { name: 'Release', charter: '**Owns:**\n- the intent queue;\n- the cut.\n\n**Never:**\n- writes feature code.' } },
  { id: '@back', parent: '@king', target_aria: 'c', state: { name: 'Backend', charter: 'Lead of the backend. Runs lanes.', lanes: { anvil: 'fleet.lane.backend.anvil', forge: 'fleet.lane.backend.forge', bad: 7 } } }
] });
assert.deepEqual(laned.roles.map(r => r.id), ['@king', '@back', '@rel'], 'a lane is not a role');
assert.deepEqual(laned.roles[1].lanes, [{ name: 'anvil', handle: 'fleet.lane.backend.anvil' }, { name: 'forge', handle: 'fleet.lane.backend.forge' }]);
assert.equal(laned.roles[2].lanes, undefined);
assert.deepEqual(laned.roles[2].owns, ['the intent queue', 'the cut']);
assert.equal(laned.roles[2].summary, 'Owns the intent queue.');
assert.ok(laned.roles[2].charter.includes('\n- the cut.'), 'the charter keeps its lines for the inspector');
assert.equal(laned.roles[1].summary, 'Lead of the backend.');

const strayCycles = ['@a', '@b'].map((id, i) => ({ id, parent: ['@b', '@a'][i], target_aria: 'x' + i, state: { name: 'Stray ' + id } }));
const selfParent = { id: '@c', parent: '@c', target_aria: 'x2', state: { name: 'Self' } };
for (const stray of [strayCycles, [selfParent], [{ id: '@d', state: { name: 'D', 'reports-to': '@e' }, target_aria: 'x3' }, { id: '@e', state: { name: 'E', 'reports-to': '@d' }, target_aria: 'x4' }]]) {
  const kept = strati.fromForms({ root: '@king', forms: [{ id: '@king', parent: null, target_aria: 'a', state: { name: 'King' } }, { id: '@lead', parent: '@king', target_aria: 'b', state: { name: 'Lead' } }, ...stray] });
  assert.deepEqual(kept.roles.map(r => r.id), ['@king', '@lead'], 'a cycle outside the root subtree leaves the order standing and is not drawn');
}

const twice = strati.fromForms({ root: '@root', forms: [
  { id: '@root', parent: null, target_aria: 'a', state: { name: 'Root' } },
  { id: '@lead', parent: '@root', target_aria: 'b', state: { name: 'Lead' } },
  { id: '@lead', parent: '@root', target_aria: 'c', state: { name: 'Lead again' } }
] });
assert.deepEqual(twice.roles.map(r => [r.id, r.title]), [['@root', 'Root'], ['@lead', 'Lead']], 'a duplicate form id keeps the first form and leaves the order standing');
assert.deepEqual(twice.duplicates, ['@lead'], 'the dropped duplicate is named');
assert.deepEqual(strati.fromForms({ root: '@root', forms: [{ id: '@root', parent: null, target_aria: 'a', state: { name: 'Root' } }] }).duplicates, []);

const chain = [{ id: '@n0', parent: null, target_aria: 'a0', state: { name: 'Root' } }];
for (let i = 1; i < 20000; i++) chain.push({ id: '@n' + i, parent: '@n' + (i - 1), target_aria: 'a' + i, state: { name: 'N' + i } });
assert.equal(strati.fromForms({ root: '@n0', forms: chain.slice().reverse() }).roles.length, 20000, 'a long chain listed child-first does not overflow the stack');

let crossSeed = 7;
const crossRand = n => (crossSeed = (crossSeed * 1664525 + 1013904223) >>> 0) % n;
for (let round = 0; round < 400; round++) {
  const order = Array.from({ length: 2 + crossRand(4) }, (_, r) => Array.from({ length: 1 + crossRand(7) }, (_, i) => r + ':' + i));
  const byRank = order.map(() => []);
  for (let r = 0; r + 1 < order.length; r++) for (let k = crossRand(12); k > 0; k--) byRank[r].push({ from: order[r][crossRand(order[r].length)], to: order[r + 1][crossRand(order[r + 1].length)] });
  const at = new Map(order.flatMap(layer => layer.map((id, i) => [id, i])));
  let brute = 0;
  for (const segs of byRank) for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    if ((at.get(segs[i].from) - at.get(segs[j].from)) * (at.get(segs[i].to) - at.get(segs[j].to)) < 0) brute++;
  }
  assert.equal(strati.crossings(order, byRank), brute, 'the crossing count matches a brute-force pair count, multi-edges and shared ends included');
}

console.log('strati: orthogonal and bundled Sugiyama layout, bands, cycle policy, A* routing and Figaro forms projection pass');
