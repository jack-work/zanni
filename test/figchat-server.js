'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mock = require('../examples/aria-mock.js');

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
const bench = { pageBytes: flags.page || 3000 };
if (flags.figaros) bench.figaros = flags.figaros;
if (flags.window) bench.window = flags.window;
if (flags.history !== undefined) bench.history = flags.history;
if (['fps', 'bytes', 'chunk'].some((k) => flags[k] !== undefined)) bench.stream = Object.fromEntries(['fps', 'bytes', 'chunk'].filter((k) => flags[k] !== undefined).map((k) => [k, flags[k]]));
const core = mock.create(Object.assign({ step, fixture, orders }, bench));
let shut = false;
let signedOut = false;
const seen = { otel: [], attach: [], upgrades: 0, refused: 0, redirected: 0, probes: 0, handsfree: [], says: [] };
const sessions = [];
const noteSession = (kind, req, url) => sessions.push({ kind, header: req.headers['x-figchat-session'] || '', query: url.searchParams.get('session') || '', traceparent: req.headers.traceparent || '' });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; media-src 'self' blob:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function file(res, rel, extra) {
  const full = path.join(dir, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!full.startsWith(dir) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end('no'); return; }
  res.writeHead(200, Object.assign({ 'Content-Type': types[path.extname(full)] || 'application/octet-stream', 'Referrer-Policy': 'no-referrer' }, extra));
  fs.createReadStream(full).pipe(res);
}

const sockets = new Set();
const gatewayPath = (pathname) => /^\/chat\/(rpc|audio|stt|attach|otel)(\/|$)/.test(pathname) ? pathname.slice('/chat'.length) : pathname;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  url.pathname = gatewayPath(url.pathname);
  if (url.pathname === '/chat/' && req.headers['sec-fetch-mode'] !== 'navigate') seen.probes++;
  if (url.pathname === '/chat/' && signedOut) { res.writeHead(302, { Location: '/auth/?rd=' + encodeURIComponent(req.url) }); res.end(); return; }
  if (url.pathname === '/chat/' && process.env.FIGCHAT_STORE) {
    const page = fs.readFileSync(path.join(dir, 'index.html'), 'utf8').replace(/data-store="[^"]*"/, 'data-store="' + process.env.FIGCHAT_STORE.replace(/[^a-z0-9-]/g, '') + '"');
    res.writeHead(200, { 'Content-Type': 'text/html', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': csp, 'Cache-Control': 'private, no-cache' });
    res.end(page);
    return;
  }
  if (url.pathname === '/chat/') { file(res, 'index.html', { 'Content-Security-Policy': csp, 'Cache-Control': 'private, no-cache' }); return; }
  if (url.pathname.startsWith('/chat/assets/')) { file(res, url.pathname.slice('/chat/assets/'.length), { 'Cache-Control': 'private, no-cache' }); return; }
  if (url.pathname === '/__state') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ids: core.ids, sent: core.sent || [], interrupts: core.interrupts || [], dropped: core.dropped, upgrades: seen.upgrades, redirected: seen.redirected, probes: seen.probes, attach: seen.attach, sessions, handsfree: seen.handsfree, says: seen.says, calls: core.calls.map((c) => c.method), quas: core.calls.filter((c) => c.method === 'figaro.qua').map((c) => c.params.traceparent || ''), otel: seen.otel }));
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
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ signedOut }));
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

function handsFree(req, socket, url) {
  const script = handsfreeScript;
  const target = url.searchParams.get('aria') || '';
  const aria = target.slice(target.indexOf('/') + 1);
  const run = { aria: target, lang: url.searchParams.get('lang'), frames: 0, zeros: 0, client: [], sent: [], closedAt: 0 };
  seen.handsfree.push(run);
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
  send(script.ready);
  reader(socket, (text) => {
    let m;
    try { m = JSON.parse(text); } catch (e) { send({ type: 'error', code: 'bad-request', text: 'not json' }); socket.end(frame(8, Buffer.alloc(0))); return; }
    run.client.push(m.type === 'quiet' ? 'quiet:' + (m.clipped_ms || 0) : m.type);
    if (m.type === 'end') { send({ type: 'done', msg, text: pending }); socket.end(frame(8, Buffer.alloc(0))); }
    else if (m.type === 'cancel') socket.end(frame(8, Buffer.alloc(0)));
    else if (m.type === 'clear') { msg++; pending = ''; }
  }, (buf) => {
    if (buf.length % 2 || buf.length > 6400) { send({ type: 'error', code: 'bad-request', text: 'bad pcm frame' }); socket.end(frame(8, Buffer.alloc(0))); return; }
    run.frames++;
    if (buf.every((b) => b === 0)) run.zeros++;
    for (const e of script.events) if (e.at === run.frames) emit(e.frame);
  });
  socket.on('close', () => { run.closedAt = Date.now(); sockets.delete(socket); });
  socket.on('error', () => sockets.delete(socket));
}

function sayAudio(req, socket, url) {
  const run = { follow: url.searchParams.get('follow') || '', say: [], cancels: 0 };
  seen.says.push(run);
  handshake(req, socket);
  sockets.add(socket);
  const text = (o) => { if (!socket.destroyed) socket.write(frame(1, Buffer.from(JSON.stringify(o)))); };
  const bin = (b) => { if (!socket.destroyed) socket.write(frame(2, b)); };
  reader(socket, (t) => {
    let m;
    try { m = JSON.parse(t); } catch (e) { return; }
    if (m.type === 'cancel') { run.cancels++; return; }
    if (m.type !== 'say') return;
    run.say.push(m.turn);
    const ms = (handsfreeScript.replyMs || 1500);
    text({ type: 'audio.start', turn: m.turn, key: 'k', format: 'pcm', rate: 24000, bits: 16, channels: 1 });
    const per = 150;
    const paced = !!handsfreeScript.paced;
    let at = 0;
    const next = () => {
      if (socket.destroyed || run.cancels) return;
      if (at >= ms) { text({ type: 'audio.end', turn: m.turn, key: 'k', audio_id: 'reply-1' }); return; }
      const n = Math.round(24000 * Math.min(per, ms - at) / 1000);
      const pcm = Buffer.alloc(n * 2);
      for (let i = 0; i < n; i++) pcm.writeInt16LE(Math.round(4000 * Math.sin(2 * Math.PI * 440 * (at / 1000 + i / 24000))), i * 2);
      text({ type: 'audio.chunk', turn: m.turn, offset: at, bytes: pcm.length });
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
