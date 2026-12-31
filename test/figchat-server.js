'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mock = require('../examples/aria-mock.js');
const speech = require('../assets/figchat/speech.js');
const { standIn } = require('./waits-stand-in.js');

const flags = {};
const positional = [];
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) flags[a.slice(2)] = Number(process.argv[++i]);
  else positional.push(a);
}
const dir = positional[0];
const step = positional[1] ? Number(positional[1]) : 15;
const fixture = process.env.FIGCHAT_FIXTURE ? JSON.parse(fs.readFileSync(process.env.FIGCHAT_FIXTURE, 'utf8')) : undefined;
const orders = process.env.FIGCHAT_ORDERS ? JSON.parse(fs.readFileSync(process.env.FIGCHAT_ORDERS, 'utf8')) : undefined;
const work = process.env.FIGCHAT_WORK ? JSON.parse(fs.readFileSync(process.env.FIGCHAT_WORK, 'utf8')) : {};
const bench = { pageBytes: flags.page || 3000 };
if (flags.figaros) bench.figaros = flags.figaros;
if (flags.window) bench.window = flags.window;
if (flags.ids) bench.quaIds = true;
if (flags.history !== undefined) bench.history = flags.history;
if (['fps', 'bytes', 'chunk'].some((k) => flags[k] !== undefined)) bench.stream = Object.fromEntries(['fps', 'bytes', 'chunk'].filter((k) => flags[k] !== undefined).map((k) => [k, flags[k]]));
const waits = flags.waits ? standIn(flags.waits) : undefined;
if (waits) Object.assign(bench, { roles: waits.roles, forms: waits.forms });
const core = mock.create(Object.assign({ step, fixture, orders }, work, bench));
let shut = false;
let signedOut = false;
let callbackMs = -1;
let breaks = 0;
const landings = [];
const inputAudio = new Set();
const seen = { otel: [], attach: [], upgrades: 0, refused: 0, redirected: 0, probes: 0, audio: 0, asked: [], inputAsked: [], handsfree: [], says: [], answers: [] };
const expired = new Set([5, 6]);
const sessions = [];
const noteSession = (kind, req, url) => sessions.push({ kind, header: req.headers['x-figchat-session'] || '', query: url.searchParams.get('session') || '', traceparent: req.headers.traceparent || '' });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; media-src 'self' blob:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const store = (process.env.FIGCHAT_STORE || 'gluck').replace(/[^a-z0-9-]/g, '');
const asHosted = (page) => /\sdata-store="/.test(page) && !process.env.FIGCHAT_STORE ? page
  : page.replace(/\sdata-store="[^"]*"/, '').replace('<div id="app"', '<div id="app" data-store="' + store + '" data-person="miller"');

function file(res, rel, extra) {
  const full = path.join(dir, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!full.startsWith(dir) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end('no'); return; }
  res.writeHead(200, Object.assign({ 'Content-Type': types[path.extname(full)] || 'application/octet-stream', 'Referrer-Policy': 'no-referrer' }, extra));
  fs.createReadStream(full).pipe(res);
}

const pictures = { files: {}, asked: [], wait: 0 };

const notify = {
  workerText: '', down: false, calls: [], refuseRing: '',
  state: {
    key: 'BAAA' + 'A'.repeat(83),
    kinds: [
      { id: 'question', title: 'Questions', say: 'Somebody waits for your answer.', on: true, stands_out: false },
      { id: 'answer', title: 'Replies to you', say: 'Somebody wrote back on an issue.', on: true, stands_out: false },
      { id: 'deployment', title: 'Deployments', say: 'Opens the page that wants your passkey.', on: true, stands_out: true },
    ],
    night: { on: false, from: '22:00', to: '07:00', zone: 'UTC' },
    devices: [],
  },
};

function notifyRoute(req, res, at) {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const say = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' }); res.end(status === 204 ? '' : JSON.stringify(body)); };
    const said = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    const s = notify.state;
    if (at === '/__notify') { if (req.method === 'POST') { const { state, ...rest } = said; Object.assign(notify, rest); Object.assign(s, state); } say(200, notify); return; }
    if (notify.absent) { res.writeHead(404); res.end('no'); return; }
    if (notify.down) { res.writeHead(502); res.end(''); return; }
    const path = at.slice('/notify/'.length);
    notify.calls.push({ method: req.method, path, body: said.subscription ? { name: said.name } : said });
    const id = path.startsWith('devices/') ? path.slice('devices/'.length) : '';
    if (path === 'devices') {
      const own = crypto.createHash('sha256').update(said.subscription.endpoint).digest('hex').slice(0, 16);
      s.devices = s.devices.filter((d) => d.id !== own).concat({ id: own, name: said.name, site: 'fig.example', on: true });
    } else if (id && req.method === 'DELETE') s.devices = s.devices.filter((d) => d.id !== id);
    else if (id) s.devices = s.devices.map((d) => (d.id === id ? Object.assign({}, d, { on: said.on }) : d));
    else if (path === 'choices') {
      if (said.kinds) s.kinds = s.kinds.map((k) => Object.assign({}, k, k.id in said.kinds ? { on: said.kinds[k.id] } : {}));
      if (said.night) s.night = said.night;
    } else if (path === 'ring') { if (notify.refuseRing) say(502, { error: notify.refuseRing }); else say(204); return; }
    say(200, s);
  });
}

const sockets = new Set();
const gatewayPath = (pathname) => /^\/chat\/(rpc|audio|stt|attach|otel|notify|picture|file)(\/|$)/.test(pathname) ? pathname.slice('/chat'.length) : pathname;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  url.pathname = gatewayPath(url.pathname);
  if (url.pathname === '/chat/' && req.headers['sec-fetch-mode'] !== 'navigate') seen.probes++;
  const tap = /^\?((?=.*\btap=[0-9a-f]{8}\b)[0-9A-Za-z=&,@%_-]{1,3000})$/.exec(url.search);
  if (url.pathname === '/chat/' && tap) res.setHeader('Set-Cookie', 'fig-tap=' + tap[1] + '; Path=/chat/; Max-Age=600; SameSite=Lax');
  if (url.pathname === '/auth/callback') {
    if (breaks > 0) { breaks -= 1; landings.push({ rd: url.searchParams.get('rd'), broken: true }); res.writeHead(204); res.end(); return; }
    const land = { rd: url.searchParams.get('rd'), broken: false };
    landings.push(land);
    res.on('close', () => { land.broken = !res.writableEnded; });
    setTimeout(() => { if (land.broken) return; signedOut = false; res.writeHead(302, { Location: land.rd }); res.end(); }, callbackMs);
    return;
  }
  if (url.pathname === '/chat/' && signedOut && callbackMs >= 0) {
    const goes = req.headers['sec-fetch-mode'] === 'navigate' || !req.headers['sec-fetch-mode'] && /text\/html/.test(req.headers.accept || '');
    res.writeHead(goes ? 302 : 401, goes ? { Location: '/auth/callback?rd=' + encodeURIComponent(req.url) } : {});
    res.end();
    return;
  }
  if (url.pathname === '/chat/' && signedOut) { res.writeHead(302, { Location: '/auth/?rd=' + encodeURIComponent(req.url) }); res.end(); return; }
  if (url.pathname === '/chat/' && fs.existsSync(path.join(dir, 'index.html'))) {
    const own = asHosted(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'));
    const more = (work.answer ? ' data-answer="' + work.answer + '"' : '') + (notify.signOut ? ' data-signout="/bye"' : '') + (pictures.site ? ' data-file="' + pictures.site + '"' : '') + (waits ? ' data-questions="' + waits.person + '" data-answer="answer"' : '');
    const page = own.replace('<div id="app"', '<div id="app"' + more);
    res.writeHead(200, { 'Content-Type': 'text/html', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': csp, 'Cache-Control': 'private, no-cache' });
    res.end(page);
    return;
  }
  if (url.pathname.startsWith('/chat/assets/')) { file(res, url.pathname.slice('/chat/assets/'.length), { 'Cache-Control': 'private, no-cache' }); return; }
  if (url.pathname === '/chat/notify-worker.js') {
    if (!notify.workerText) { file(res, 'notify-worker.js', { 'Cache-Control': 'private, no-cache' }); return; }
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'private, no-cache' });
    res.end(notify.workerText);
    return;
  }
  if (url.pathname.startsWith('/notify/') || url.pathname.startsWith('/__notify')) { notifyRoute(req, res, url.pathname); return; }
  if (url.pathname === '/__pictures' && req.method === 'POST') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const said = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (said.wait !== undefined) pictures.wait = said.wait;
      if (said.site !== undefined) pictures.site = said.site;
      for (const t of said.turns || []) Object.assign(core.arias[said.aria].turns.find((x) => x.id === t.id), t);
      for (const [at, data] of Object.entries(said.files || {})) pictures.files[at] = Buffer.from(data, 'base64');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(pictures.asked));
    });
    return;
  }
  if (/^\/(picture|file)\//.test(url.pathname)) {
    const at = url.pathname.replace(/^\/picture\//, '').replace(/^\//, '') + (url.searchParams.get('call') ? '/' + url.searchParams.get('call') : '');
    pictures.asked.push({ at, size: url.searchParams.get('size') || '' });
    const data = pictures.files[at];
    setTimeout(() => {
      res.writeHead(data ? 200 : 404, { 'Content-Type': data ? 'image/png' : 'text/plain', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
      res.end(data || 'no');
    }, pictures.wait);
    return;
  }
  if (waits && (url.pathname === '/chat/answer' || url.pathname === '/__ask')) {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const said = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      if (url.pathname === '/__ask' && said.ask !== undefined) waits.ask(core, said.ask);
      if (url.pathname === '/__ask' && said.close !== undefined) waits.close(core, waits.idOf(said.close));
      const [status, words] = url.pathname === '/__ask' ? [200, ''] : waits.answer(core, said);
      seen.answers.push(said);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ said: words }));
    });
    return;
  }
  if (url.pathname === '/__state') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ids: core.ids, sent: core.sent || [], interrupts: core.interrupts || [], dropped: core.dropped, upgrades: seen.upgrades, redirected: seen.redirected, probes: seen.probes, attach: seen.attach, sessions, handsfree: seen.handsfree, says: seen.says, answers: seen.answers, audio: seen.audio, asked: seen.asked, inputAsked: seen.inputAsked, calls: core.calls.map((c) => c.method), quas: core.calls.filter((c) => c.method === 'figaro.qua').map((c) => c.params.traceparent || ''), quaParams: core.calls.filter((c) => c.method === 'figaro.qua').map((c) => c.params), otel: seen.otel }));
    return;
  }
  if (url.pathname.startsWith('/otel/v1/') && req.method === 'POST') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { body = null; }
      seen.otel.push({ path: url.pathname, type: req.headers['content-type'] || '', header: req.headers['x-figchat-session'] || '', body });
      res.writeHead(body ? 200 : 400, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
      res.end('{}');
    });
    return;
  }
  if (url.pathname.startsWith('/__turns/')) {
    const a = core.arias[url.pathname.slice('/__turns/'.length)];
    res.writeHead(a ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(a ? a.turns.map((t) => ({ id: t.id, inquiry: t.inquiry, sealed: !!t.sealed, nodes: t.nodes.map((n) => ({ type: n.type, markdown: n.markdown || '' })) })) : []));
    return;
  }
  if (url.pathname === '/__orders' && req.method === 'POST') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      core.setOrders(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
    return;
  }
  if (url.pathname === '/__forget') {
    const ok = core.forget(url.searchParams.get('id') || '');
    res.writeHead(ok ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end('{}');
    return;
  }
  if (url.pathname === '/__handsfree' && req.method === 'POST') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      handsfreeScript = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
    return;
  }
  if (url.pathname === '/__handsfree/emit' && req.method === 'POST') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const ok = !!handsfreeLive;
      if (ok) handsfreeLive(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      res.writeHead(ok ? 200 : 409, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
    return;
  }
  if (url.pathname === '/__reply' && req.method === 'POST') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const want = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      core.nextReply = want.text;
      core.nextReplyChunks = want.chunks || 0;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
    return;
  }
  if (url.pathname === '/__shut') {
    shut = url.searchParams.get('on') !== '0';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ shut }));
    return;
  }
  if (url.pathname === '/__session') {
    signedOut = url.searchParams.get('gone') !== '0';
    breaks = Number(url.searchParams.get('breaks') || 0);
    callbackMs = url.searchParams.has('callback') ? Number(url.searchParams.get('callback')) : -1;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ signedOut, landings }));
    return;
  }
  if (url.pathname === '/__drop') {
    const n = core.drop();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ dropped: n }));
    return;
  }
  if (url.pathname === '/attach' && req.method === 'POST') {
    noteSession('attach', req, url);
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const name = req.headers['x-attach-name'];
      const out = core.upload(new Uint8Array(Buffer.concat(chunks)), typeof name === 'string' ? decodeURIComponent(name) : '');
      seen.attach.push({ status: out.status, name: typeof name === 'string' ? decodeURIComponent(name) : '', type: req.headers['content-type'] || '' });
      res.writeHead(out.status, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
      res.end(JSON.stringify(out.body));
    });
    return;
  }
  if (url.pathname.startsWith('/audio/key/')) {
    noteSession(req.headers.range === 'bytes=0-0' ? 'audio-key-status' : 'audio-key', req, url);
    const publicKey = decodeURIComponent(url.pathname.slice('/audio/key/'.length));
    if (/\/input-0-\d+\/out$/.test(publicKey) && !inputAudio.has(publicKey)) {
      res.writeHead(404, { 'Cache-Control': 'private, no-store' }); res.end('gone'); return;
    }
    const gone = /:(\d+)\/out$/.exec(decodeURIComponent(url.pathname));
    if (gone && expired.has(Number(gone[1]))) { res.writeHead(404, { 'Cache-Control': 'private, no-store' }); res.end('gone'); return; }
    const pcm = Buffer.concat(speech.chunks('replay').map((b) => Buffer.from(b)));
    const wav = Buffer.alloc(44 + pcm.length);
    wav.write('RIFF', 0); wav.writeUInt32LE(36 + pcm.length, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(pcm.length, 40);
    pcm.copy(wav, 44);
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    const head = { 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store' };
    if (!m) { res.writeHead(200, Object.assign(head, { 'Content-Length': wav.length })); res.end(wav); return; }
    const from = m[1] ? Number(m[1]) : 0, to = m[2] ? Math.min(Number(m[2]), wav.length - 1) : wav.length - 1;
    res.writeHead(206, Object.assign(head, { 'Content-Range': 'bytes ' + from + '-' + to + '/' + wav.length, 'Content-Length': to - from + 1 }));
    res.end(wav.subarray(from, to + 1));
    return;
  }
  res.writeHead(404); res.end('no');
});

function frame(opcode, payload) {
  const n = payload.length;
  let head;
  if (n < 126) head = Buffer.from([0x80 | opcode, n]);
  else if (n < 65536) head = Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]);
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, payload]);
}

function handshake(req, socket) {
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
}

function reader(socket, onText, onBinary) {
  let buf = Buffer.alloc(0);
  let parts = [], kind = 0;
  socket.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      let len = buf[1] & 127, at = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); at = 10; }
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4);
      const data = Buffer.from(buf.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
      const opcode = buf[0] & 15, fin = (buf[0] & 128) !== 0;
      buf = buf.subarray(at + 4 + len);
      if (opcode === 1 || opcode === 2 || opcode === 0) {
        if (opcode !== 0) { kind = opcode; parts = []; }
        parts.push(data);
        if (!fin) continue;
        const whole = Buffer.concat(parts);
        parts = [];
        if (kind === 1) onText(whole.toString('utf8'));
        else if (kind === 2 && onBinary) onBinary(whole);
      }
      else if (opcode === 8) { socket.end(frame(8, Buffer.alloc(0))); return; }
      else if (opcode === 9) socket.write(frame(10, data));
    }
  });
}

function audioSocket(req, socket, aria) {
  seen.audio++;
  handshake(req, socket);
  sockets.add(socket);
  const send = (o) => { if (!socket.destroyed) socket.write(frame(1, Buffer.from(JSON.stringify(o)))); };
  const turns = {};
  send(Object.assign({ type: 'ready', aria, store: 'gluck', input: true }, handsfreeScript.audio || {}));
  const tap = (e) => {
    if (e.aria !== aria || socket.destroyed) return;
    const key = 'gluck/' + aria + ':' + e.turn + '/out';
    if (e.type === 'begin') { turns[e.turn] = { fed: 0, offset: 0, started: false, node: null }; return; }
    const t = turns[e.turn];
    if (!t) return;
    if (e.type === 'prose') {
      if (t.node !== e.node) { t.node = e.node; t.fed = 0; }
      for (;;) {
        const cut = speech.sentences(e.text, t.fed);
        if (cut < 0) break;
        const piece = e.text.slice(t.fed, cut).trim();
        t.fed = cut;
        if (!piece) continue;
        if (!t.started) { t.started = true; send({ type: 'audio.start', turn: e.turn, key, format: 'pcm', rate: 24000, bits: 16, channels: 1, node: e.node, cursor: e.turn + '.' + (e.node + 1) }); }
        speech.chunks(piece).forEach((pcm) => {
          send({ type: 'audio.chunk', turn: e.turn, node: e.node, cursor: e.turn + '.' + (e.node + 1), offset: t.offset, bytes: pcm.byteLength });
          socket.write(frame(2, Buffer.from(pcm)));
          t.offset += pcm.byteLength;
        });
      }
    } else if (e.type === 'seal' && t.started) {
      if (e.reason === 'interrupted') send({ type: 'audio.cancel', turn: e.turn, key, why: 'interrupt' });
      else send({ type: 'audio.end', turn: e.turn, key });
      delete turns[e.turn];
    }
  };
  core.taps.push(tap);
  const done = () => { sockets.delete(socket); const i = core.taps.indexOf(tap); if (i >= 0) core.taps.splice(i, 1); };
  const say = (turn) => {
    seen.asked.push(turn);
    const key = 'gluck/' + aria + ':' + turn + '/out';
    const t = core.arias[aria] && core.arias[aria].turns.find((x) => x.id === turn);
    if (!t) { send({ type: 'error', turn: turn, code: 'bad-turn', text: 'no such turn' }); return; }
    if (!t.sealed) { send({ type: 'error', turn: turn, code: 'open', text: 'the turn is still running' }); return; }
    const node = t.nodes.findIndex((n) => n.type === 'prose' && n.markdown);
    if (node < 0) { send({ type: 'error', turn: turn, code: 'silent', text: 'the turn has no prose' }); return; }
    if (turn === 6) { expired.delete(6); send({ type: 'audio.stored', turn: turn, key: key }); return; }
    const text = t.nodes[node].markdown.split(/(?<=[.!?])\s/)[0];
    let offset = 0;
    send({ type: 'audio.start', turn: turn, key: key, format: 'pcm', rate: 24000, bits: 16, channels: 1, node: node, cursor: turn + '.' + (node + 1), say: true });
    speech.chunks(text).forEach((pcm) => {
      send({ type: 'audio.chunk', turn: turn, node: node, cursor: turn + '.' + (node + 1), offset: offset, bytes: pcm.byteLength });
      socket.write(frame(2, Buffer.from(pcm)));
      offset += pcm.byteLength;
    });
    send({ type: 'audio.end', turn: turn, key: key });
  };
  reader(socket, (text) => { try { const msg = JSON.parse(text); if (msg.type === 'say' && msg.source === 'input') inputSay(aria, socket, msg, send); else if (msg.type === 'say') say(Number(msg.turn)); else if (msg.type === 'cancel') Object.keys(turns).forEach((k) => { send({ type: 'audio.cancel', turn: Number(k), key: 'gluck/' + aria + ':' + k + '/out', why: 'client' }); delete turns[k]; }); } catch (e) {} });
  socket.on('close', done);
  socket.on('error', done);
}

const HANDSFREE_DEFAULT = {
  ready: { type: 'ready', stop: { text: 'over and out', source: 'default' }, threshold: 0.9, gap_ms: 100 },
  events: [
    { at: 5, frame: { type: 'partial', msg: 1, text: 'check the build' } },
    { at: 10, frame: { type: 'partial', msg: 1, text: 'check the build and tell me what broke over and out' } },
    { at: 15, frame: { type: 'sent', msg: 1, text: 'check the build and tell me what broke over and out' } },
    { at: 20, frame: { type: 'partial', msg: 2, text: 'then' } }
  ]
};
let handsfreeScript = HANDSFREE_DEFAULT;
let handsfreeLive = null;

function handsFree(req, socket, url) {
  const script = handsfreeScript;
  const target = url.searchParams.get('aria') || '';
  const aria = target.slice(target.indexOf('/') + 1);
  const run = { aria: target, lang: url.searchParams.get('lang'), frames: 0, zeros: 0, client: [], sent: [], closedAt: 0, at: [], replies: [], leaked: 0, mutedFrames: 0, ended: '' };
  let reply = null;
  let muted = false;
  let idle = null;
  const fail = (code, close) => { if (run.ended) return; run.ended = code; send({ type: 'error', code, text: code }); socket.end(frame(8, Buffer.from([close >> 8, close & 255]))); };
  const asked = url.searchParams.getAll('reply_stream');
  run.replyStream = asked.join(',');
  const filling = () => (mode === 'fill' || mode === 'retire') && !!reply && !reply.quiet;
  let mode = 'pass';
  const arm = () => {
    clearTimeout(idle);
    if (!script.idleMs || muted || filling()) return;
    idle = setTimeout(() => fail('idle', 1011), script.idleMs);
  };
  if (url.searchParams.get('reply_stream') === 'probe') seen.handsfreeProbes = (seen.handsfreeProbes || 0) + 1;
  else seen.handsfree.push(run);
  handshake(req, socket);
  sockets.add(socket);
  const send = (o) => { if (!socket.destroyed) socket.write(frame(1, Buffer.from(JSON.stringify(o)))); };
  let msg = 1;
  let pending = '';
  const emit = (f) => {
    if (f.type === 'partial') { if (f.msg < msg) return; pending = f.text; }
    if (f.type === 'sent') {
      if (f.msg < msg) return;
      if (!core.prompt(aria, f.text)) { send({ type: 'error', code: 'send', text: 'refused', msg: f.msg, kept: f.text }); socket.end(frame(8, Buffer.alloc(0))); return; }
      run.sent.push(f.text);
      msg = f.msg + 1;
      pending = '';
    }
    send(f);
  };
  handsfreeLive = emit;
  if (script.refuse) { send({ type: 'error', code: script.refuse, text: 'hands-free is turned off on this gateway' }); socket.end(frame(8, Buffer.concat([Buffer.from([3, 240]), Buffer.from(script.refuse)]))); return; }
  const badStream = (text) => { run.ended = 'bad-request'; send({ type: 'error', code: 'bad-request', text }); socket.end(frame(8, Buffer.concat([Buffer.from([3, 240]), Buffer.from('bad-request')]))); };
  if (asked.length && !script.ask) { badStream('the reply_stream query field is taken only by a gateway started with --handsfree-reply-stream ask'); return; }
  if (asked.length > 1 || (asked.length === 1 && asked[0] !== 'fill' && asked[0] !== 'retire')) { badStream('the reply_stream query field must be fill or retire, given once'); return; }
  if (asked.length) mode = asked[0];
  run.mode = mode;
  send(script.ready);
  arm();
  reader(socket, (text) => {
    let m;
    try { m = JSON.parse(text); } catch (e) { send({ type: 'error', code: 'bad-request', text: 'not json' }); socket.end(frame(8, Buffer.alloc(0))); return; }
    run.client.push(m.type === 'quiet' ? 'quiet:' + (m.clipped_ms || 0) : m.type);
    run.at.push([m.type, Date.now()]);
    if (m.type === 'speaking') { reply = { speaking: Date.now(), quiet: 0, mic: 0 }; run.replies.push(reply); if (mode === 'retire') run.retired = (run.retired || 0) + 1; }
    if (m.type === 'quiet' && reply) reply.quiet = Date.now();
    if (m.type === 'mute') muted = true;
    if (m.type === 'unmute') { muted = false; if (script.unmute === 'refuse') { fail('speech', 1011); return; } }
    arm();
    if (m.type === 'end') { send({ type: 'done', msg, text: pending }); socket.end(frame(8, Buffer.alloc(0))); }
    else if (m.type === 'cancel') socket.end(frame(8, Buffer.alloc(0)));
    else if (m.type === 'clear') { msg++; pending = ''; }
  }, (buf) => {
    if (buf.length % 2 || buf.length > 6400) { send({ type: 'error', code: 'bad-request', text: 'bad pcm frame' }); socket.end(frame(8, Buffer.alloc(0))); return; }
    run.frames++;
    const zero = buf.every((b) => b === 0);
    if (zero) run.zeros++;
    if (muted) run.mutedFrames++;
    if (!zero && reply && !reply.quiet) run.leaked++;
    if (!zero && reply && reply.quiet && !reply.mic) reply.mic = Date.now();
    arm();
    for (const e of script.events) if (e.at === run.frames) emit(e.frame);
  });
  socket.on('close', () => { clearTimeout(idle); run.closedAt = Date.now(); sockets.delete(socket); if (handsfreeLive === emit) handsfreeLive = null; });
  socket.on('error', () => sockets.delete(socket));
}

function inputSay(aria, socket, m, send) {
  const identity = { turn: m.turn, source: 'input', from: m.from, part: m.part };
  const sendInput = (f) => send(Object.assign({}, f, identity));
  const t = core.arias[aria] && core.arias[aria].turns.find((x) => x.id === m.turn);
  const parts = t && (t.inquiry_segments && t.inquiry_segments.length ? t.inquiry_segments.map((p) => p.text) : [t.inquiry]);
  if (!parts || m.from !== 0 || !Number.isSafeInteger(m.part) || m.part < 0 || !parts[m.part]) {
    sendInput({ type: 'error', code: 'bad-selector', text: 'no such input' }); return;
  }
  const key = 'gluck/' + aria + ':' + m.turn + '/input-0-' + m.part + '/out';
  seen.inputAsked.push({ turn: m.turn, from: m.from, part: m.part, text: parts[m.part] });
  sendInput({ type: 'audio.start', key, format: 'pcm', rate: 24000, bits: 16, channels: 1, node: 0, cursor: m.turn + '.0', say: true });
  let offset = 0;
  for (const pcm of speech.chunks(parts[m.part])) {
    sendInput({ type: 'audio.chunk', node: 0, cursor: m.turn + '.0', offset, bytes: pcm.byteLength });
    socket.write(frame(2, Buffer.from(pcm)));
    offset += pcm.byteLength;
  }
  inputAudio.add(key);
  sendInput({ type: 'audio.end', key });
}

function sayAudio(req, socket, url) {
  let counted = false;
  const run = { follow: url.searchParams.get('follow') || '', say: [], cancels: 0 };
  seen.says.push(run);
  handshake(req, socket);
  sockets.add(socket);
  const text = (o) => { if (!socket.destroyed) socket.write(frame(1, Buffer.from(JSON.stringify(o)))); };
  const bin = (b) => { if (!socket.destroyed) socket.write(frame(2, b)); };
  const aria = url.pathname.split('/').pop();
  const ready = Object.assign({ type: 'ready', aria, store: 'gluck', input: true }, handsfreeScript.audio || {});
  if (handsfreeScript.sayReadyMs) setTimeout(() => text(ready), handsfreeScript.sayReadyMs);
  else text(ready);
  reader(socket, (t) => {
    let m;
    try { m = JSON.parse(t); } catch (e) { return; }
    if (!counted) { counted = true; seen.audio++; }
    if (m.type === 'cancel') { run.cancels++; return; }
    if (m.type !== 'say') return;
    if (m.source === 'input') { inputSay(aria, socket, m, text); return; }
    run.say.push(m.turn);
    seen.asked.push(m.turn);
    const ms = (handsfreeScript.replyMs || 1500);
    const spokenTurn = core.arias[aria] && core.arias[aria].turns.find((t) => t.id === m.turn);
    const found = spokenTurn ? spokenTurn.nodes.findIndex((n) => n.type === 'prose' && n.markdown) : -1;
    const node = found < 0 ? 0 : found;
    text({ type: 'audio.start', turn: m.turn, key: 'k', format: 'pcm', rate: 24000, bits: 16, channels: 1, node, cursor: m.turn + '.' + node, say: true });
    const per = 150;
    const paced = !!handsfreeScript.paced;
    let at = 0;
    const next = () => {
      if (socket.destroyed || run.cancels) return;
      if (at >= ms) { text({ type: 'audio.end', turn: m.turn, key: 'k', audio_id: 'reply-1' }); return; }
      const n = Math.round(24000 * Math.min(per, ms - at) / 1000);
      const pcm = Buffer.alloc(n * 2);
      for (let i = 0; i < n; i++) pcm.writeInt16LE(Math.round(4000 * Math.sin(2 * Math.PI * 440 * (at / 1000 + i / 24000))), i * 2);
      text({ type: 'audio.chunk', turn: m.turn, node, cursor: m.turn + '.' + node, offset: at, bytes: pcm.length });
      bin(pcm);
      at += per;
      if (paced) setTimeout(next, per); else next();
    };
    next();
  });
  socket.on('close', () => sockets.delete(socket));
  socket.on('error', () => sockets.delete(socket));
}

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://x');
  url.pathname = gatewayPath(url.pathname);
  const origin = req.headers.origin || '';
  const same = origin === 'http://' + req.headers.host || (!origin && !!process.env.FIGCHAT_BARE_ORIGIN);
  const say = /^\/audio\/([0-9a-f]{32})$/.exec(url.pathname);
  if (same && say && url.searchParams.get('follow') === 'say') { noteSession('say-ws', req, url); sayAudio(req, socket, url); return; }
  if (same && say) { noteSession('audio-ws', req, url); audioSocket(req, socket, say[1]); return; }
  if (same && url.pathname === '/stt/handsfree' && handsfreeScript.off) { socket.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n'); return; }
  if (same && url.pathname === '/stt/handsfree' && /^[a-z0-9-]+\/[0-9a-f]{32}$/.test(url.searchParams.get('aria') || '')) { noteSession('handsfree-ws', req, url); handsFree(req, socket, url); return; }
  if (url.pathname !== '/rpc' || !same) { seen.refused++; socket.destroy(); return; }
  if (signedOut) { seen.redirected++; socket.end('HTTP/1.1 302 Found\r\nLocation: /auth/\r\nContent-Length: 0\r\n\r\n'); return; }
  seen.upgrades++;
  noteSession('gateway-ws', req, url);
  sockets.add(socket);
  handshake(req, socket);
  if (shut) { socket.destroy(); return; }
  const conn = core.attach({
    text: (s) => { if (!socket.destroyed) socket.write(frame(1, Buffer.from(s))); },
    close: () => socket.destroy()
  });
  reader(socket, (text) => conn.receive(text));
  socket.on('close', () => { sockets.delete(socket); conn.close(); });
  socket.on('error', () => { sockets.delete(socket); conn.close(); });
});

server.listen(0, '127.0.0.1', () => { process.stdout.write(String(server.address().port) + '\n'); });
