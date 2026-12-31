'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const source = fs.readFileSync(path.join(__dirname, '..', 'web', 'worker', 'notify-worker.js'), 'utf8');

class Channel {
  constructor() {
    this.port1 = {};
    this.port2 = { postMessage: (data) => setImmediate(() => this.port1.onmessage({ data })) };
  }
}

function worker(scope, pages = []) {
  const on = {}, log = { shown: [], closed: [], opened: [] };
  const standing = ['a', 'b'].map((tag) => ({ tag, close: () => log.closed.push(tag) }));
  const self = {
    addEventListener: (name, f) => { on[name] = f; },
    skipWaiting: () => { log.skipped = true; return Promise.resolve(); },
    registration: { scope, showNotification: async (title, o) => { log.shown.push({ title, ...o }); }, getNotifications: async () => standing },
    clients: { claim: async () => { log.claimed = true; }, matchAll: async () => pages, openWindow: async (u) => { log.opened.push(u); } },
  };
  vm.runInNewContext(source, { self, URL, Set, Array, Promise, setTimeout: (f) => setTimeout(f, 5), clearTimeout, MessageChannel: Channel });
  const fire = async (name, event) => {
    const waits = [];
    on[name]({ waitUntil: (p) => waits.push(p), ...event });
    await Promise.all(waits);
    return log;
  };
  return { on, fire, push: (said) => fire('push', { data: { json: () => JSON.parse(said) } }), tap: (navigate) => fire('notificationclick', { notification: { close() {}, data: { navigate } } }) };
}

const plain = (v) => JSON.parse(JSON.stringify(v));
const HOME = 'https://fig.example.org/chat/';

(async () => {
  assert.deepStrictEqual(Object.keys(worker(HOME).on).sort(), ['activate', 'install', 'notificationclick', 'push'], 'push and tap only: a fetch handler or a cache could hold an old fig back');
  assert(!/caches|fetch/.test(source));

  let log = await worker(HOME).push(JSON.stringify({ web_push: 8030, notification: { title: 'T', body: 'B', tag: 'x', navigate: HOME, icon: 'https://elsewhere/i.png' } }));
  assert.deepStrictEqual(plain(log.shown), [{ title: 'T', data: { navigate: HOME }, body: 'B', tag: 'x', renotify: true }]);

  log = await worker(HOME).push(JSON.stringify({ kind: 'deployment', stands_out: true, notification: { title: 'T', tag: 'x', navigate: HOME, actions: [{ action: 'yes', title: 'Yes' }] } }));
  assert.deepStrictEqual(plain(log.shown), [{ title: 'T', data: { navigate: HOME }, tag: 'x', renotify: true, requireInteraction: true }], 'one that stands out stays, and carries no button');

  for (const bad of ['', 'null', '7', '{"notification":{}}', '{"notification":{"title":3}}']) {
    log = await worker(HOME).push(bad);
    assert.strictEqual(log.shown.length, 1, 'a push that can not be read still shows something: ' + bad);
    assert.strictEqual(log.shown[0].title, 'figaro');
  }

  log = await worker(HOME).push('{"away":["b"]}');
  assert.deepStrictEqual([log.closed, log.shown], [['b'], []]);

  const taps = [
    [HOME + '#/order/local/all/x', HOME + '#/order/local/all/x'],
    ['https://order.example.org/#/local/all/x/focus/open', 'https://order.example.org/#/local/all/x/focus/open'],
    ['https://approvals.example.org/a/1', 'https://approvals.example.org/a/1'],
    ['https://fig.example.org/elsewhere/', HOME],
    ['https://order.example.org.evil.org/', HOME],
    ['https://user@order.example.org/', HOME],
    ['http://order.example.org/', HOME],
    ['https://keel.example.org/a/b#c', 'https://keel.example.org/a/b#c'],
    ['https://notexample.org/', HOME],
    ['https://example.org.evil.org/', HOME],
    ['https://fig.example.org:8443/chat/', HOME],
    ['javascript:alert(1)', HOME],
    ['//evil.org/chat/', HOME],
    ['', HOME],
    [undefined, HOME],
  ];
  for (const [asked, went] of taps) assert.deepStrictEqual((await worker(HOME).tap(asked)).opened, [went], 'a tap on ' + asked);
  assert.deepStrictEqual((await worker('https://fig--lane.example.org/chat/').tap('https://order.example.org/')).opened, ['https://order.example.org/']);

  const went = [];
  const page = (name, seen, postMessage = () => {}) => ({ postMessage, visibilityState: seen, focused: false, focus: async () => { went.push(name + ' focus'); }, navigate: async (u) => { went.push(name + ' ' + u); } });
  log = await worker(HOME, [page('back', 'hidden'), page('front', 'visible')]).tap(HOME + '#/a');
  assert.deepStrictEqual([went, log.opened], [['front focus', 'front ' + HOME + '#/a'], []]);
  const stuck = { visibilityState: 'visible', focus: async () => { throw new Error(); }, navigate: async () => { throw new Error(); } };
  assert.deepStrictEqual((await worker(HOME, [stuck]).tap(HOME)).opened, [HOME]);
  went.length = 0;
  const heard = page('open', 'visible', (said, [port]) => { went.push(said.open); port.postMessage('open'); });
  log = await worker(HOME, [heard]).tap(HOME + '?tap=1#/b');
  assert.deepStrictEqual([went, log.opened], [['open focus', HOME + '?tap=1#/b'], []], 'a page that answers moves by itself and is not loaded anew');
  went.length = 0;
  await worker(HOME, [heard]).tap('https://keel.example.org/a');
  assert.deepStrictEqual(went, [], 'a page of another site is opened, never told to fig');
  console.log('ok   notify-worker');
})().catch((e) => { console.error(e); process.exit(1); });
