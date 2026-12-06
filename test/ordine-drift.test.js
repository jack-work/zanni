'use strict';
const assert = require('node:assert/strict');
const ordine = require('../assets/ordine/ordine.js');

const model = {
  root: '@c0dec69e',
  roles: [
    { id: '@c0dec69e', title: 'King', manager: null },
    { id: '@c0de075907b1303648286f98374af338', title: 'Engineer', manager: '@c0dec69e', aliases: [{ id: '@c0deb2213e36b0da167e9d27a372ffd8' }] },
    { id: '@c0dee13eb5f05c04735d9a321e6fbc98', title: 'Zanni', manager: '@c0dec69e' }
  ]
};
const body = {
  generated_at: '2026-11-20T01:00:00Z', source: 'figaro-apply-roles --check -j',
  roles: [
    { role: 'king', id: '@c0dec69e', status: 'ok', changes: [] },
    { role: 'figaro-engineer', id: '@c0de075907b1303648286f98374af338', status: 'drift', changes: [{ key: 'system.model', live: '"gpt-6.1"', want: '"claude-opus-4-5"' }, { key: 'system.fanout.quota', live: 4, want: 8 }] },
    { role: 'el-arquitecto', id: '@c0deb2213e36b0da167e9d27a372ffd8', status: 'drift', changes: [{ key: 'name', live: '"x"', want: '"y"' }] },
    { role: 'il-zanni', id: '@c0dee13eb5f05c04735d9a321e6fbc98', status: 'drift', unseated: true, changes: [] },
    { role: 'ghost', id: '@ffffffffffffffffffffffffffffffff', status: 'extra', changes: [] },
    { role: 'weird', id: '@c0dec69ef6e5', status: '<script>', changes: 'nope' }
  ]
};
const d = ordine.driftFor(model, body);
assert.equal(d.state, 'ok');
assert.equal(d.roles['@c0dec69e'].status, 'error', 'an unknown status is an error, never ok, and the worst status of a seat wins');
assert.equal(d.roles['@c0de075907b1303648286f98374af338'].changes.length, 3, 'the alias form drift joins its primary seat');
assert.equal(d.roles['@c0de075907b1303648286f98374af338'].changes[1].live, '4', 'values are exact JSON text');
assert.equal(d.roles['@c0dee13eb5f05c04735d9a321e6fbc98'].unseated, true);
assert.deepEqual(d.outside.map((o) => o.id), ['@ffffffffffffffffffffffffffffffff']);
assert.equal(ordine.driftFor(model, null).state, 'failed');
assert.equal(ordine.driftFor(model, { roles: 'x' }).state, 'failed');
assert.equal(ordine.driftFor(model, { roles: [{ id: 'short', status: 'drift' }] }).outside.length, 1, 'ids too short to match prefix-wise do not match anything');

const near = { root: '@frontend-lead', roles: [{ id: '@frontend-lead', title: 'Lead', manager: null }, { id: '@frontend-lead-2', title: 'Lead 2', manager: '@frontend-lead' }] };
const nd = ordine.driftFor(near, { roles: [{ id: '@frontend-lead-2', status: 'drift', changes: [] }, { id: '@frontend-lead', status: 'ok', changes: [] }] });
assert.equal(nd.roles['@frontend-lead-2'].status, 'drift', 'drift goes to the exact role id before a shorter id that prefixes it');
assert.equal(nd.roles['@frontend-lead'].status, 'ok');
const twin = { root: '@c0ffee00', roles: [{ id: '@c0ffee00', title: 'Root', manager: null }, { id: '@c0ffee0011', title: 'A', manager: '@c0ffee00' }, { id: '@c0ffee0022', title: 'B', manager: '@c0ffee00' }] };
assert.deepEqual(ordine.driftFor(twin, { roles: [{ id: '@c0ffee001', status: 'drift', changes: [] }] }).outside.map(o => o.id), ['@c0ffee001'], 'a prefix that fits two roles goes to neither');

function reply(status, json) { return { status, json: async () => json }; }
const order = { root: '@king', forms: [{ id: '@king', parent: null, target_aria: 'a', state: { 'role-name': 'King of Malta' } }, { id: '@kingdeputy1', parent: '@king', target_aria: 'b', state: { 'role-name': 'Deputy' } }], topology: {}, arias: [{ id: 'a', state: 'active' }, { id: 'b', state: 'idle' }] };
const hierarchy = { status: 'current', observed_at: 't', orders: [order] };

(async () => {
  const states = [];
  const view = { update: (s) => states.push(s) };
  const fetchWith = (driftReply) => async (url) => (url === 'hierarchy' ? reply(200, hierarchy) : driftReply(url));
  const feed = ordine.feed(view, { fetch: fetchWith(() => reply(200, { generated_at: 'g', roles: [{ id: '@kingdeputy1', status: 'drift', changes: [{ key: 'k', live: 'a', want: 'b' }] }] })), url: 'hierarchy', driftUrl: 'drift', immediate: false });
  await feed.refresh();
  let last = states.at(-1);
  assert.equal(last.status, 'current');
  assert.equal(last.model.drift.state, 'ok');
  assert.equal(last.model.drift.roles['@kingdeputy1'].changes[0].want, 'b');

  for (const [name, answer] of [['HTTP 502', () => reply(502, {})], ['HTTP 403', () => reply(403, {})], ['no answer', () => { throw new Error('net'); }], ['unreadable', () => reply(200, 'x')]]) {
    const f = ordine.feed({ update: (s) => states.push(s) }, { fetch: fetchWith(answer), url: 'hierarchy', driftUrl: 'drift', immediate: false });
    await f.refresh();
    last = states.at(-1);
    assert.equal(last.status, 'current', name + ': the hierarchy still shows');
    assert.equal(last.model.drift.state, 'failed', name + ': a drift check that did not run is never shown as clean');
    assert.deepEqual(last.model.drift.roles, {});
  }

  const plain = ordine.feed({ update: (s) => states.push(s) }, { fetch: fetchWith(() => { throw new Error('must not be asked'); }), url: 'hierarchy', immediate: false });
  await plain.refresh();
  assert.equal(states.at(-1).model.drift, undefined, 'without driftUrl the page has no drift claim at all');
  console.log('Order drift: seat mapping, exact values, aliases, outside seats, failed checks never clean');
})();
