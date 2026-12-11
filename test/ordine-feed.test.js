'use strict';
const assert = require('node:assert/strict');
const ordine = require('../assets/ordine/ordine.js');

function fakeView() {
  const states = [];
  return { states, update(state) { states.push(state); }, last() { return states.at(-1); } };
}

function reply(status, body) {
  return { status, json: async () => { if (body instanceof Error) throw body; return body; } };
}

function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

const order = {
  root: '@king',
  forms: [
    { id: '@king', handle: '@quartz-heron', parent: null, target_aria: 'aria-king', state: { 'role-name': 'King of Malta', charter: 'Seat of spain.' } },
    { id: '@eng', handle: '@mellow-sparrow', parent: '@king', target_aria: 'aria-eng', state: { 'role-name': 'Falcon Engineer' } },
    { id: '@zanni', handle: '@copper-lantern', parent: '@king', target_aria: 'aria-zanni', state: { 'role-name': 'Il Pittore' } },
    { id: '@zap', handle: '@velvet-anchor', parent: '@king', target_aria: 'aria-zap', state: { 'role-name': 'El Barquero' } }
  ],
  topology: { 'aria-w1': 'aria-eng' },
  arias: [
    { id: 'aria-king', handle: 'quartz-pelican', state: 'active' },
    { id: 'aria-eng', handle: 'amber-compass', state: 'active' },
    { id: 'aria-zanni', handle: 'hollow-thimble', state: 'active' },
    { id: 'aria-zap', handle: 'maple-ferry', state: 'dormant' },
    { id: 'aria-w1', handle: 'pebble-orchard', state: 'dormant', mantra: 'Pager topology views' }
  ]
};
const second = { root: '@other', forms: [{ id: '@other', parent: null, target_aria: 'aria-o', state: { name: 'Other order' } }], topology: {}, arias: [{ id: 'aria-o', state: 'idle' }] };
const current = { status: 'current', observed_at: '2026-11-17T04:00:00Z', orders: [order, second] };

(async () => {
  const view = fakeView();
  const calls = [];
  const feed = ordine.feed(view, {
    url: 'hierarchy', immediate: false, uiOwner: '@copper-lantern', deploymentOwner: '@velvet-anchor',
    fetch: async (url, init) => { calls.push([url, init]); return reply(200, current); }
  });
  assert.equal(await feed.refresh(), 'current');
  assert.equal(calls[0][0], 'hierarchy');
  assert.equal(calls[0][1].cache, 'no-store');
  assert.deepEqual(view.states.map(s => s.status), ['loading', 'current']);
  const model = view.last().model;
  assert.equal(model.root, '@king');
  assert.deepEqual(model.roles.map(r => r.id), ['@king', '@zap', '@eng', '@zanni']);
  assert.deepEqual(model.workers.map(w => w.id), ['aria-w1']);
  assert.ok(model.communications.some(c => c.from === '@eng' && c.to === '@zanni' && c.kind === 'ui'));
  assert.ok(model.communications.some(c => c.from === '@zanni' && c.to === '@zap' && c.kind === 'deployment'));
  assert.equal(view.last().observedAt, '2026-11-17T04:00:00Z');
  assert.deepEqual(feed.roots(), ['@king', '@other']);
  assert.equal(feed.select('@other'), 'current');
  assert.equal(view.last().model.root, '@other');

  async function outcome(res) {
    const v = fakeView();
    const f = ordine.feed(v, { immediate: false, fetch: async () => { if (res instanceof Error) throw res; return res; } });
    const status = await f.refresh();
    assert.equal(v.last().status, status);
    assert.equal(v.last().model, undefined, 'only current carries a model');
    assert.deepEqual(f.roots(), []);
    return status;
  }
  assert.equal(await outcome(reply(200, { status: 'empty', observed_at: 'x' })), 'empty', 'No owned orders');
  assert.equal(await outcome(reply(200, { status: 'current', orders: [] })), 'empty');
  assert.equal(await outcome(reply(401, { status: 'signedout' })), 'signedout');
  assert.equal(await outcome(reply(403, { status: 'denied' })), 'denied');
  assert.equal(await outcome(reply(503, { status: 'unavailable' })), 'unavailable');
  assert.equal(await outcome(reply(500, {})), 'unavailable');
  assert.equal(await outcome(reply(200, new Error('bad json'))), 'unavailable');
  assert.equal(await outcome(reply(200, { status: 'current', orders: [{ root: 7 }] })), 'unavailable');
  assert.equal(await outcome(reply(200, { status: 'current' })), 'unavailable');
  assert.equal(await outcome(new Error('network')), 'unavailable');

  const slow = fakeView();
  const gates = [deferred(), deferred()];
  let n = 0;
  const raced = ordine.feed(slow, { immediate: false, fetch: () => gates[n++].promise });
  const first = raced.refresh();
  const latest = raced.refresh();
  gates[1].resolve(reply(403, { status: 'denied' }));
  assert.equal(await latest, 'denied');
  gates[0].resolve(reply(200, current));
  assert.equal(await first, 'superseded', 'an older reply never restores a withdrawn tree');
  assert.equal(slow.last().status, 'denied');

  const polled = fakeView();
  let answer = reply(200, current);
  const quiet = ordine.feed(polled, { immediate: false, fetch: async () => answer });
  await quiet.refresh();
  const before = polled.states.length;
  await quiet.poll();
  assert.deepEqual(polled.states.slice(before).map(s => s.status), ['current'], 'a quiet poll keeps the tree until its reply');
  for (const down of [new Error('network'), reply(503, { status: 'unavailable' }), reply(502, {}), reply(200, new Error('bad json'))]) {
    answer = down;
    const mark = polled.states.length;
    assert.equal(await quiet.poll(), 'stale', 'a failed quiet poll keeps the chart and calls it stale');
    assert.deepEqual(polled.states.slice(mark).map(s => s.status), ['stale']);
    assert.deepEqual(quiet.roots(), ['@king', '@other'], 'a stale feed keeps its orders');
  }
  answer = new Error('network');
  assert.equal(await quiet.poll(), 'stale', 'stale stays stale on the next failed poll');
  answer = reply(200, current);
  assert.equal(await quiet.poll(), 'current', 'a good poll after stale is current again');
  answer = new Error('network');
  assert.equal(await quiet.refresh(), 'unavailable', 'a loud refresh that fails is unavailable');
  answer = reply(200, current);
  await quiet.refresh();
  answer = reply(403, { status: 'denied' });
  await quiet.poll();
  assert.equal(polled.last().status, 'denied', 'a refused poll withdraws the tree');
  answer = reply(200, current);
  await quiet.refresh();
  assert.equal(quiet.withdraw(), 'signedout');
  assert.deepEqual(quiet.roots(), []);
  quiet.close();
  assert.equal(await quiet.refresh(), 'closed');

  const doubled = fakeView();
  const twice = { ...order, forms: [...order.forms, { ...order.forms[1], target_aria: 'aria-other' }] };
  const dupFeed = ordine.feed(doubled, { url: 'hierarchy', immediate: false, fetch: async () => reply(200, { status: 'current', orders: [twice] }) });
  assert.equal(await dupFeed.refresh(), 'current', 'a duplicate form id does not take the order down');
  assert.deepEqual(doubled.last().model.duplicates, ['@eng']);
  dupFeed.close();

  const requests = require('./fixtures/ordine-feed-requests.json');
  for (const c of requests.cases) {
    const seen = [];
    const fetch = async (url, init) => {
      seen.push({ url, init: JSON.parse(JSON.stringify(init)) });
      Object.assign(init, c.mutate);
      return url === c.options.url ? reply(200, current) : reply(200, { roles: [] });
    };
    const probe = ordine.feed(fakeView(), { ...c.options, immediate: false, fetch });
    await probe.refresh();
    probe.close();
    assert.deepEqual(seen, c.calls, c.name);
  }

  console.log('Order feed: current projection, No owned orders, refusals, malformed replies, stale replies and quiet polls pass');
})().catch(e => { console.error(e); process.exit(1); });
