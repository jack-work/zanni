'use strict';
const fs = require('node:fs');
const path = require('node:path');
const strati = require('../../assets/strati/strati.js');
const ordine = require('../../assets/ordine/ordine.js');

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : (args[i + 1] === undefined || args[i + 1].startsWith('--') ? true : args[i + 1]); };
const RUNS = Number(opt('runs', 400)), SEED = Number(opt('seed', 1)), OUT = opt('out', '');

function rng(seed) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const r = n => Math.floor(next() * n);
  return { next, r, pick: list => list[r(list.length)], chance: p => next() < p, between: (lo, hi) => lo + r(hi - lo + 1) };
}

function overlap(a, b) { return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y; }
function hits(p, q, n) {
  return p.x === q.x
    ? p.x > n.x && p.x < n.x + n.width && Math.max(p.y, q.y) > n.y && Math.min(p.y, q.y) < n.y + n.height
    : p.y > n.y && p.y < n.y + n.height && Math.max(p.x, q.x) > n.x && Math.min(p.x, q.x) < n.x + n.width;
}
function walkNumbers(value, where, bad, depth = 0) {
  if (depth > 6) return;
  if (typeof value === 'number') { if (!Number.isFinite(value)) bad.push(where + '=' + value); return; }
  if (value === undefined && where.endsWith('.x')) bad.push(where + '=undefined');
  if (Array.isArray(value)) value.forEach((v, i) => walkNumbers(v, where + '[' + i + ']', bad, depth + 1));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walkNumbers(v, where + '.' + k, bad, depth + 1);
}

function checkOrthogonal(graph, result, opts) {
  const out = [];
  const bad = [];
  walkNumbers(result.nodes, 'nodes', bad); walkNumbers(result.edges, 'edges', bad);
  if (bad.length) out.push('non-finite-coordinate');
  const byId = new Map(result.nodes.map(n => [n.id, n]));
  if (byId.size !== graph.nodes.length) out.push('node-count-changed');
  const width = result.width;
  for (const n of result.nodes) {
    if (!(n.x >= 0 && n.x + n.width <= width)) out.push('node-outside-width');
    if (!(n.y >= 0 && n.y + n.height <= result.height)) out.push('node-outside-height');
  }
  for (let i = 0; i < result.nodes.length; i++) for (let j = i + 1; j < result.nodes.length; j++) if (overlap(result.nodes[i], result.nodes[j])) out.push('node-overlap');
  for (const e of result.edges) {
    const a = byId.get(e.from), b = byId.get(e.to);
    if (!a || !b || !e.points || e.points.length < 2) { out.push('edge-malformed'); continue; }
    if (e.from === e.to) continue;
    const reversed = e.reversed;
    const [top, bottom] = reversed ? [b, a] : [a, b];
    if (!(top.rank < bottom.rank)) out.push(reversed ? 'reversed-edge-rank-order' : 'edge-rank-order');
    for (let i = 1; i < e.points.length; i++) {
      const p = e.points[i - 1], q = e.points[i];
      if (!(p.x === q.x || p.y === q.y)) { out.push('nonorthogonal-segment'); break; }
      if (!(p.x >= 0 && p.x <= width && q.x >= 0 && q.x <= width)) out.push('edge-outside-width');
      if (!reversed && q.y < p.y) out.push('edge-climbs');
      for (const n of result.nodes) if (hits(p, q, n)) out.push('edge-through-node');
    }
  }
  if (result.metrics && result.metrics.crossingsAfter > result.metrics.crossingsBefore) out.push('crossings-increased');
  if (opts.columns && result.metrics && result.metrics.columns > opts.columns) out.push('too-many-columns');
  return out;
}

function checkBundled(graph, result) {
  const out = [];
  const bad = [];
  walkNumbers(result.nodes, 'nodes', bad); walkNumbers(result.edges, 'edges', bad);
  if (bad.length) out.push('non-finite-coordinate');
  for (let i = 0; i < result.nodes.length; i++) for (let j = i + 1; j < result.nodes.length; j++) if (overlap(result.nodes[i], result.nodes[j])) out.push('node-overlap');
  for (const n of result.nodes) if (n.x < 0 || n.y < 0) out.push('node-negative');
  for (const e of result.edges) {
    if (typeof e.d !== 'string' || /NaN|undefined|Infinity/.test(e.d)) out.push('bad-path-d');
    if (!e.mid || !Number.isFinite(e.mid.x) || !Number.isFinite(e.mid.y)) out.push('bad-mid');
  }
  return out;
}

function randomGraph(g, shape) {
  const n = shape.nodes ?? g.between(1, 40);
  const nodes = Array.from({ length: n }, (_, i) => {
    const node = { id: shape.ids ? shape.ids(i) : 'n' + i, width: shape.fixedWidth ?? g.between(60, 240), height: g.between(30, 140) };
    if (shape.bands) node.band = g.r(shape.bands);
    if (shape.orders && g.chance(0.5)) node.order = g.r(n);
    return node;
  });
  const edges = [];
  const density = shape.density ?? g.next() * 2.5;
  const count = Math.floor(n * density);
  for (let k = 0; k < count; k++) {
    let a = g.r(n), b = g.r(n);
    if (!shape.cycles) { if (a === b) continue; if (a > b) [a, b] = [b, a]; }
    else if (a === b && !shape.selfLoops) continue;
    edges.push({ from: nodes[a].id, to: nodes[b].id });
    if (shape.multi && g.chance(0.2)) edges.push({ from: nodes[a].id, to: nodes[b].id });
  }
  if (shape.tree) for (let i = 1; i < n; i++) edges.push({ from: nodes[g.r(i)].id, to: nodes[i].id });
  return { nodes, edges };
}

const findings = new Map();
function note(kind, detail) {
  const f = findings.get(kind);
  if (f) { f.count++; return f; }
  const created = { kind, count: 1, ...detail };
  findings.set(kind, created);
  return created;
}

function shrinkGraph(graph, fails) {
  let g = JSON.parse(JSON.stringify(graph));
  let progress = true;
  while (progress) {
    progress = false;
    for (let i = g.edges.length - 1; i >= 0; i--) {
      const t = { nodes: g.nodes, edges: g.edges.filter((_, j) => j !== i) };
      if (fails(t)) { g = t; progress = true; }
    }
    for (let i = g.nodes.length - 1; i >= 0; i--) {
      const id = g.nodes[i].id;
      const t = { nodes: g.nodes.filter((_, j) => j !== i), edges: g.edges.filter(e => e.from !== id && e.to !== id) };
      if (t.nodes.length && fails(t)) { g = t; progress = true; }
    }
    for (const n of g.nodes) for (const key of ['width', 'height']) {
      const old = n[key];
      for (const v of [100, 60]) if (old !== v) { n[key] = v; if (fails(g)) { progress = true; break; } n[key] = old; }
    }
  }
  return g;
}

function runStrati(graph, options) {
  const t0 = process.hrtime.bigint();
  const frozen = JSON.stringify(graph);
  let result, error = null;
  try { result = strati.layout(graph, options); } catch (e) { error = e; }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { result, error, ms, mutated: JSON.stringify(graph) !== frozen };
}

const EXPECTED = /cycle|Width budget|Unknown layout endpoint|Duplicate layout node/;

function fuzzStrati() {
  const g = rng(SEED);
  const shapes = [
    { name: 'dag', opts: () => ({ width: g.pick([320, 620, 900, 1200]) }), shape: () => ({ density: g.next() * 2 }) },
    { name: 'tree', opts: () => ({ width: g.pick([320, 620, 1200]) }), shape: () => ({ tree: true, nodes: g.between(1, 60) }) },
    { name: 'multi', opts: () => ({ width: 900 }), shape: () => ({ multi: true, density: 1.5 }) },
    { name: 'bundled', opts: () => ({ routing: 'bundled' }), shape: () => ({ density: g.next() * 2 }) },
    { name: 'cyclic-ortho', opts: () => ({ allowCycles: true, width: g.pick([620, 1200]) }), shape: () => ({ cycles: true, density: 1.2 }) },
    { name: 'cyclic-bundled', opts: () => ({ allowCycles: true, routing: 'bundled' }), shape: () => ({ cycles: true, density: 1.2 }) },
    { name: 'selfloop', opts: () => ({ allowCycles: true, width: 900 }), shape: () => ({ cycles: true, selfLoops: true, density: 1 }) },
    { name: 'banded', opts: () => ({ width: 1200, allowCycles: g.chance(0.5) }), shape: () => ({ bands: g.between(2, 4), cycles: g.chance(0.5), density: 1.2 }) },
    { name: 'banded-bundled', opts: () => ({ routing: 'bundled', allowCycles: true }), shape: () => ({ bands: g.between(2, 4), cycles: true, density: 1.2 }) },
    { name: 'ordered', opts: () => ({ width: 900 }), shape: () => ({ orders: true, density: 1 }) },
    { name: 'narrow-cols', opts: () => ({ width: 1200, maxColumns: g.between(1, 3), nodeGap: g.between(0, 60), layerGap: g.between(32, 120) }), shape: () => ({ density: 1 }) },
    { name: 'one-column', opts: () => ({ width: 300, maxColumns: 1 }), shape: () => ({ density: 1.5, fixedWidth: 200 }) },
    { name: 'odd-ids', opts: () => ({ width: 900 }), shape: () => ({ ids: i => g.pick(['__proto__', 'constructor', 'toString', 'a b', '', '0', 'é' + i, '#' + i]) + '/' + i, density: 1 }) },
    { name: 'wide-fan', opts: () => ({ width: 1200 }), shape: () => ({ nodes: g.between(20, 80), tree: false, density: 0 }) }
  ];
  for (let run = 0; run < RUNS; run++) {
    const s = shapes[run % shapes.length];
    const options = s.opts(), shapeOpts = s.shape();
    const graph = randomGraph(g, shapeOpts);
    if (s.name === 'wide-fan') for (let i = 1; i < graph.nodes.length; i++) graph.edges.push({ from: graph.nodes[0].id, to: graph.nodes[i].id });
    const first = runStrati(graph, options);
    const checkResult = gr => {
      const r = runStrati(gr, options);
      if (r.error) return EXPECTED.test(r.error.message) ? null : 'throw:' + r.error.message;
      const probs = options.routing === 'bundled' ? checkBundled(gr, r.result) : checkOrthogonal(gr, r.result, { columns: options.maxColumns ?? 4 });
      return probs[0] || null;
    };
    const outcome = first.error ? (EXPECTED.test(first.error.message) ? null : 'throw:' + first.error.message) : (options.routing === 'bundled' ? checkBundled(graph, first.result) : checkOrthogonal(graph, first.result, { columns: options.maxColumns ?? 4 }))[0] || null;
    if (first.mutated) note('strati:input-mutated:' + s.name, { surface: 'strati.layout', severity: 'medium', shape: s.name, options, seed: SEED, run });
    if (first.error && !EXPECTED.test(first.error.message)) {
      const f = note('strati:throws:' + first.error.message.slice(0, 60), { surface: 'strati.layout', severity: 'high', shape: s.name, options, seed: SEED, run });
      if (f.count === 1) f.repro = shrinkGraph(graph, gr => String(checkResult(gr)).startsWith('throw:'));
    } else if (outcome) {
      const f = note('strati:' + outcome + ':' + (options.routing || 'orthogonal') + (options.allowCycles ? ':cycles' : ''), { surface: 'strati.layout', severity: 'medium', shape: s.name, options, seed: SEED, run });
      if (f.count === 1) f.repro = shrinkGraph(graph, gr => checkResult(gr) === outcome);
    }
    if (!first.error) {
      const again = runStrati(graph, options);
      if (JSON.stringify(again.result) !== JSON.stringify(first.result)) note('strati:nondeterministic:' + s.name, { surface: 'strati.layout', severity: 'medium', options, seed: SEED, run });
    }
    if (first.ms > 250) note('strati:slow:' + s.name, { surface: 'strati.layout', severity: 'low', ms: Math.round(first.ms), nodes: graph.nodes.length, edges: graph.edges.length, options });
  }
}

const WORDS = ['anvil', 'bobbin', 'cleat', 'dowel', 'easel', 'forge', 'gimlet', 'hasp', 'ingot', 'jig', 'kiln', 'lathe'];
const word = g => g.pick(WORDS) + '-' + g.pick(WORDS);

function randomForms(g, shape) {
  const leads = shape.leads ?? g.between(0, 10);
  const forms = [{ id: '@root', handle: '@r-' + word(g), parent: null, target_aria: 'a-root', state: { 'role-name': 'Root ' + word(g), charter: 'Root charter. Second sentence.' } }];
  const arias = [{ id: 'a-root', handle: word(g), state: 'active', mantra: 'Root' }];
  const ids = ['@root'];
  for (let i = 0; i < leads; i++) {
    const id = '@lead' + i;
    const state = { 'role-name': 'Lead ' + word(g), charter: g.chance(0.5) ? '**Owns:**\n- a;\n- b.\n\nBody.' : '' };
    if (g.chance(0.5)) state.lanes = Object.fromEntries(Array.from({ length: g.r(shape.lanes ?? 12) }, () => [word(g) + g.r(5), 'fleet.lane.' + word(g)]));
    if (g.chance(0.1)) state.lifecycle = { status: g.pick(['inactive', 'routing-alias', 'active']) };
    forms.push({ id, handle: '@h' + i + '-' + word(g), parent: '@root', target_aria: g.chance(0.9) ? 'a-lead' + i : '', state });
    arias.push({ id: 'a-lead' + i, handle: word(g), state: g.pick(['active', 'dormant', 'idle']), mantra: 'Lead ' + i });
    ids.push(id);
    for (let s = 0; s < g.r(shape.staff ?? 5); s++) {
      const sid = id + 's' + s;
      forms.push({ id: sid, handle: '@s' + i + s, parent: g.chance(0.6) || s === 0 ? id : id + 's' + g.r(s), target_aria: 'a-s' + i + s, state: { 'role-name': 'Staff ' + word(g), charter: 'Staff.' } });
      arias.push({ id: 'a-s' + i + s, handle: word(g), state: 'active', mantra: 'staff' });
      ids.push(sid);
    }
  }
  const workerCount = g.r(shape.workers ?? 20);
  const topology = {};
  const holders = arias.map(a => a.id);
  for (let w = 0; w < workerCount; w++) {
    const id = 'a-w' + w;
    const parent = w && g.chance(0.4) ? 'a-w' + g.r(w) : g.pick(holders);
    arias.push({ id, handle: word(g) + w, state: g.pick(['active', 'dormant', 'idle', 'retired', 'live']), mantra: g.chance(0.1) ? 'SUCCEEDED: x' : 'work ' + w, parent });
    if (g.chance(0.5)) topology[id] = parent;
  }
  return { root: '@root', forms: g.chance(0.5) ? forms : forms.slice().reverse(), topology, arias };
}

function hostile(g, snap) {
  const s = JSON.parse(JSON.stringify(snap));
  const pick = () => { const f = g.pick(s.forms); if (!f.state) f.state = {}; return f; };
  switch (g.r(12)) {
    case 0: { const f = pick(); f.parent = f.id; break; }
    case 1: { const a = pick(), b = pick(); a.parent = b.id; b.parent = a.id; break; }
    case 2: { const f = pick(); f.parent = '@missing'; break; }
    case 3: { const f = pick(); f.target_aria = 'a-root'; break; }
    case 4: { const k = s.forms.length; s.forms.push({ id: '@orphan1-' + k, parent: '@orphan2-' + k, target_aria: 'x', state: {} }, { id: '@orphan2-' + k, parent: '@orphan1-' + k, target_aria: 'y', state: {} }); break; }
    case 5: { const f = pick(); f.state.lanes = { '': 'x', a: 3, b: null, c: 'ok' }; break; }
    case 6: { const f = pick(); f.state.charter = '**Owns:**\n' + '- item;\n'.repeat(500); break; }
    case 7: { const f = pick(); f.state['role-name'] = '<img src=x onerror=alert(1)>' + 'x'.repeat(400); break; }
    case 8: s.arias.forEach(a => { if (a.id.startsWith('a-w')) a.parent = g.pick(s.arias).id; }); break;
    case 9: { const f = pick(); if (f.id !== s.root && !s.forms.some(o => o.id === '__proto__')) f.id = '__proto__'; break; }
    case 10: s.forms.forEach(f => { f.handle = '@same'; }); break;
    case 11: { const f = g.pick(s.forms); f.state = null; break; }
  }
  return s;
}

function checkOrder(snap, options) {
  const out = [];
  let model;
  try { model = ordine.fromForms(snap, options); } catch (e) { return { throws: 'fromForms:' + e.message, out }; }
  const roleIds = new Set(model.roles.map(r => r.id));
  if (roleIds.size !== model.roles.length) out.push('duplicate-role-ids');
  const workerIds = new Set(model.workers.map(w => w.id));
  if (workerIds.size !== model.workers.length) out.push('duplicate-worker-ids');
  for (const w of model.workers) if (roleIds.has(w.id)) out.push('worker-id-equals-role-id');
  for (const r of model.roles) if (r.id !== model.root && !roleIds.has(r.manager)) out.push('role-manager-missing');
  const frozen = JSON.stringify(model);
  let closed;
  try { closed = ordine.layout(model); } catch (e) { return { throws: 'layout:' + e.message, out, model }; }
  const leads = model.roles.filter(r => r.manager === model.root).map(r => r.id);
  const graphs = [closed];
  for (const id of leads) {
    try { graphs.push(ordine.layout(model, { expanded: id })); } catch (e) { return { throws: 'layout-open:' + e.message, out, model }; }
  }
  if (JSON.stringify(model) !== frozen) out.push('layout-mutates-model');
  for (const gr of graphs.slice(0, 4)) {
    const ids = gr.nodes.map(n => n.id);
    for (let k = 0; k < 6; k++) {
      const from = ids[(k * 7) % ids.length], to = ids[(k * 3 + 1) % ids.length];
      const t0 = process.hrtime.bigint();
      let route;
      try { route = ordine.handoffRoute(gr, { from, to, kind: 'ui' }); } catch (e) { out.push('handoffRoute-throws'); continue; }
      if (Number(process.hrtime.bigint() - t0) / 1e6 > 100) out.push('handoffRoute-slow');
      if (!route) continue;
      for (let i = 1; i < route.points.length; i++) {
        const a = route.points[i - 1], b = route.points[i];
        if (a.x !== b.x && a.y !== b.y) out.push('handoff-nonorthogonal');
        for (const n of gr.nodes) if (hits(a, b, n)) out.push('handoff-through-node');
      }
    }
  }
  for (const gr of graphs) {
    const bad = [];
    walkNumbers(gr.nodes, 'nodes', bad); walkNumbers(gr.edges, 'edges', bad);
    if (bad.length) out.push('non-finite-coordinate');
    const boxes = new Map();
    for (const n of gr.nodes) {
      if (boxes.has(n.id)) out.push('node-drawn-twice');
      boxes.set(n.id, n);
      if (!(n.x >= 0 && n.y >= 0 && n.x + n.width <= gr.width && n.y + n.height <= gr.height)) out.push('node-off-sheet');
    }
    for (let i = 0; i < gr.nodes.length; i++) for (let j = i + 1; j < gr.nodes.length; j++) if (overlap(gr.nodes[i], gr.nodes[j])) out.push('node-overlap');
    for (const e of gr.edges) for (let i = 1; i < e.points.length; i++) {
      const p = e.points[i - 1], q = e.points[i];
      if (p.x !== q.x && p.y !== q.y) out.push('nonorthogonal');
      for (const n of gr.nodes) if (hits(p, q, n)) out.push('stroke-through-node');
    }
    for (const gp of gr.groups) {
      for (const n of gr.nodes) {
        const inside = n.x >= gp.x && n.y >= gp.y && n.x + n.width <= gp.x + gp.width && n.y + n.height <= gp.y + gp.height;
        if (!inside && overlap(n, gp)) out.push('node-straddles-region');
      }
      if (gp.y + gp.height > gr.height) out.push('region-off-sheet');
    }
    for (const lab of gr.labels) for (const n of gr.nodes) if (lab.x >= n.x && lab.x <= n.x + n.width && lab.y + 16 > n.y && lab.y < n.y + n.height) out.push('label-on-node');
  }
  return { out, model, graphs };
}

function shrinkSnapshot(snap, options, fails) {
  let s = JSON.parse(JSON.stringify(snap));
  let progress = true;
  while (progress) {
    progress = false;
    for (const key of ['forms', 'arias']) for (let i = s[key].length - 1; i >= 0; i--) {
      const t = { ...s, [key]: s[key].filter((_, j) => j !== i) };
      if (fails(t)) { s = t; progress = true; }
    }
    for (const k of Object.keys(s.topology || {})) { const t = { ...s, topology: { ...s.topology } }; delete t.topology[k]; if (fails(t)) { s = t; progress = true; } }
  }
  return s;
}

function fuzzOrder() {
  const g = rng(SEED + 7);
  for (let run = 0; run < RUNS; run++) {
    const shape = g.pick([{}, { leads: 3, lanes: 30, workers: 40 }, { leads: 14, staff: 8, workers: 60 }, { leads: 1, staff: 12, workers: 60 }, { leads: 0 }]);
    let snap = randomForms(g, shape);
    const hostileRun = run % 3 === 0;
    if (hostileRun) { for (let k = g.between(1, 3); k > 0; k--) snap = hostile(g, snap); }
    const options = g.chance(0.5) ? { uiOwner: '@lead0', deploymentOwner: '@lead1' } : {};
    if (g.chance(0.2)) options.includeInactive = true;
    const res = checkOrder(snap, options);
    const label = hostileRun ? 'hostile' : 'valid';
    const problem = res.throws || res.out[0];
    if (problem) {
      const f = note('ordine:' + (res.throws ? 'throws:' : '') + (res.throws ? res.throws : res.out[0]) + ':' + label, { surface: 'ordine.fromForms/layout', severity: res.throws ? (hostileRun ? 'medium' : 'high') : 'medium', seed: SEED, run, options });
      if (f.count === 1) {
        const fails = t => { const r = checkOrder(t, options); return (r.throws || r.out[0]) === problem; };
        f.repro = shrinkSnapshot(snap, options, fails);
      }
    }
  }
}

function median(list) { const s = list.slice().sort((a, b) => a - b); return s[s.length >> 1]; }
function time(fn, reps) {
  const t = [];
  for (let i = 0; i < reps; i++) { const t0 = process.hrtime.bigint(); fn(); t.push(Number(process.hrtime.bigint() - t0) / 1e6); }
  return { median_ms: +median(t).toFixed(2), max_ms: +Math.max(...t).toFixed(2) };
}

function bench() {
  const g = rng(99);
  const table = { strati: [], ordine: [] };
  for (const n of [10, 50, 100, 200, 400]) {
    for (const routing of ['orthogonal', 'bundled']) {
      const graph = randomGraph(g, { nodes: n, density: 1.4 });
      let note_ = null;
      let t;
      try { t = time(() => strati.layout(graph, { routing, width: 1200 }), n > 200 ? 1 : 3); } catch (e) { note_ = e.message; }
      table.strati.push({ nodes: n, edges: graph.edges.length, routing, ...(t || {}), error: note_ });
    }
  }
  for (const [leads, lanes, workers, staff] of [[6, 9, 6, 0], [10, 12, 30, 3], [14, 20, 60, 6], [20, 40, 120, 6]]) {
    const snap = randomForms(rng(5), { leads, lanes, workers, staff });
    const options = { uiOwner: '@lead0', deploymentOwner: '@lead1' };
    const row = { leads, lanes, workers, staff, forms: snap.forms.length, arias: snap.arias.length };
    Object.assign(row, { fromForms: time(() => ordine.fromForms(snap, options), 5) });
    const model = ordine.fromForms(snap, options);
    Object.assign(row, { layoutClosed: time(() => ordine.layout(model), 5) });
    const busiest = model.roles.filter(r => r.manager === model.root).map(r => [r.id, ordine.members(model, r.id)]).sort((a, b) => b[1].lanes.length + b[1].forks.length - a[1].lanes.length - a[1].forks.length)[0];
    if (busiest) {
      const open = ordine.layout(model, { expanded: busiest[0] });
      row.busiest = { id: busiest[0], lanes: busiest[1].lanes.length, forks: busiest[1].forks.length, nodes: open.nodes.length };
      row.layoutOpen = time(() => ordine.layout(model, { expanded: busiest[0] }), 5);
      const edges = (model.communications || []).filter(c => c.from === busiest[0] || c.to === busiest[0]).slice(0, 1);
      const probe = { from: open.nodes.find(n => n.kind === 'lead' && n.id !== busiest[0])?.id, to: busiest[0], kind: 'ui' };
      row.handoffRoute_one = time(() => ordine.handoffRoute(open, probe), 5);
      const fromSelected = model.communications.filter(c => c.from === probe.from);
      row.handoffs_for_one_selection = fromSelected.length;
      row.handoffRoute_all_for_selection = time(() => fromSelected.forEach(c => ordine.handoffRoute(open, c)), 3);
      void edges;
    }
    table.ordine.push(row);
  }
  const bigmodel = (() => { const m = { root: 'r', roles: [{ id: 'r', title: 'R', manager: null }], workers: [] }; for (let i = 0; i < 3000; i++) m.roles.push({ id: 'l' + i, title: 'L', manager: 'r' }); return m; })();
  table.ordine.push({ case: '3000 leads closed overview', layout: time(() => ordine.layout(bigmodel), 3) });
  const chain = (() => { const m = { root: 'r', roles: [{ id: 'r', title: 'R', manager: null }], workers: [] }; for (let i = 0; i < 5000; i++) m.roles.push({ id: 'c' + i, title: 'C', manager: i ? 'c' + (i - 1) : 'r' }); return m; })();
  try { table.ordine.push({ case: '5000-deep chain', layout: time(() => ordine.layout(chain), 1) }); } catch (e) { table.ordine.push({ case: '5000-deep chain', error: e.message }); }
  return table;
}

if (opt('canary', false)) {
  const g = rng(1), graph = randomGraph(g, { nodes: 12, density: 1.2 });
  const good = strati.layout(graph, { width: 900 });
  const clean = checkOrthogonal(graph, good, { columns: 4 });
  const broken = JSON.parse(JSON.stringify(good));
  broken.nodes[1].x = broken.nodes[0].x; broken.nodes[1].y = broken.nodes[0].y;
  broken.edges[0].points[1].x += 1;
  broken.nodes[2].width = NaN;
  const caught = new Set(checkOrthogonal(graph, broken, { columns: 4 }));
  const need = ['node-overlap', 'nonorthogonal-segment', 'non-finite-coordinate'];
  const missed = need.filter(k => !caught.has(k));
  console.log(JSON.stringify({ clean, caught: [...caught], missed }));
  process.exitCode = clean.length || missed.length ? 1 : 0;
} else if (opt('dump', false)) {
  const g = rng(SEED + 11), list = [];
  for (let i = 0; i < Number(opt('dump', 12)); i++) {
    const shape = g.pick([{}, { leads: 3, lanes: 30, workers: 40 }, { leads: 14, staff: 8, workers: 60 }, { leads: 1, staff: 12, workers: 60 }, { leads: 0 }]);
    list.push(randomForms(g, shape));
  }
  console.log(JSON.stringify(list));
} else if (opt('bench', false)) {
  const table = bench();
  const text = JSON.stringify(table, null, 2);
  if (OUT) fs.writeFileSync(OUT, text + '\n'); else console.log(text);
} else {
  fuzzStrati();
  fuzzOrder();
  const list = [...findings.values()].sort((a, b) => a.kind.localeCompare(b.kind));
  const text = JSON.stringify({ seed: SEED, runs: RUNS, findings: list }, null, 2);
  if (OUT) fs.writeFileSync(OUT, text + '\n'); else console.log(text);
  console.error(list.length + ' distinct findings');
  process.exitCode = list.length ? 1 : 0;
}
void path;
