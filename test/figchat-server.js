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
const seen = { otel: [], attach: [], upgrades: 0, refused: 0, redirected: 0, probes: 0, stt: [], retranscribed: [], stream: [] };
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
const gatewayPath = (pathname) => /^\/chat\/(rpc|stt|attach|otel)(\/|$)/.test(pathname) ? pathname.slice('/chat'.length) : pathname;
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
    res.end(JSON.stringify({ ids: core.ids, sent: core.sent || [], interrupts: core.interrupts || [], dropped: core.dropped, upgrades: seen.upgrades, redirected: seen.redirected, probes: seen.probes, attach: seen.attach, stt: seen.stt, retranscribed: seen.retranscribed, sessions, stream: seen.stream, calls: core.calls.map((c) => c.method), quas: core.calls.filter((c) => c.method === 'figaro.qua').map((c) => c.params.traceparent || ''), otel: seen.otel }));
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
  if (url.pathname === '/stt' && req.method === 'POST') {
    noteSession('stt', req, url);
    let size = 0;
    const type = req.headers['content-type'] || '';
    req.on('data', (c) => { size += c.length; });
    req.on('end', () => {
      seen.stt.push({ type, size, aria: url.searchParams.get('aria') });
      const ok = /^audio\/(webm|mp4|ogg)/.test(type);
      const code = !ok ? 415 : size > 10 * 1024 * 1024 ? 413 : 200;
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
      res.end(JSON.stringify(code === 200 ? { text: 'what is the crossing count', duration_ms: 1500, audio_id: 'stt-1' } : { error: code === 415 ? 'unsupported audio type' : 'too large' }));
    });
    return;
  }
  if (url.pathname.startsWith('/stt/key/') && req.method === 'POST') {
    noteSession('stt-key', req, url);
    const key = decodeURIComponent(url.pathname.slice('/stt/key/'.length));
    seen.retranscribed.push(key);
    const clip = /\/in$/.test(key);
    res.writeHead(clip ? 200 : 400, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
    res.end(JSON.stringify(clip ? { text: 're-heard words', duration_ms: 900, audio_id: 'stt-1' } : { error: 'not a clip key' }));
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

function sttStream(req, socket, url) {
  const run = { aria: url.searchParams.get('aria'), lang: url.searchParams.get('lang'), at: Date.now(), frames: [], first: 0, ended: false, cancelled: false, closedAt: 0 };
  seen.stream.push(run);
  handshake(req, socket);
  sockets.add(socket);
  const send = (o) => { if (!socket.destroyed) socket.write(frame(1, Buffer.from(JSON.stringify(o)))); };
  const finals = [];
  send({ type: 'ready' });
  const fail = (code, text) => { send({ type: 'error', code, text }); socket.end(frame(8, Buffer.alloc(0))); };
  reader(socket, (text) => {
    let msg;
    try { msg = JSON.parse(text); } catch (e) { fail('bad-request', 'not json'); return; }
    if (msg.type === 'end') {
      run.ended = true;
      send({ type: 'done', audio_id: 'stream-1', duration_ms: run.frames.length * 40, text: finals.join(' ') + (finals.length ? ' ' : '') + 'please' });
      socket.end(frame(8, Buffer.alloc(0)));
    } else if (msg.type === 'cancel') {
      run.cancelled = true;
      socket.end(frame(8, Buffer.alloc(0)));
    } else fail('bad-request', 'unknown frame');
  }, (buf) => {
    if (buf.length % 2 || buf.length > 6400) { fail('bad-request', 'bad pcm frame'); return; }
    if (!run.first) run.first = Date.now();
    run.frames.push(buf.length);
    const n = run.frames.length;
    if (n === 5) send({ type: 'partial', text: 'what is', offset_ms: 0 });
    else if (n === 10) { finals.push('what is the crossing count'); send({ type: 'final', text: 'what is the crossing count', offset_ms: 0, duration_ms: 400 }); }
    else if (n === 12) send({ type: 'partial', text: 'please', offset_ms: 500 });
  });
  socket.on('close', () => { run.closedAt = Date.now(); sockets.delete(socket); });
  socket.on('error', () => sockets.delete(socket));
}

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://x');
  url.pathname = gatewayPath(url.pathname);
  const origin = req.headers.origin || '';
  const same = origin === 'http://' + req.headers.host || (!origin && !!process.env.FIGCHAT_BARE_ORIGIN);
  if (same && url.pathname === '/stt/stream' && /^gluck\/[0-9a-f]{32}$/.test(url.searchParams.get('aria') || '')) { noteSession('stt-ws', req, url); sttStream(req, socket, url); return; }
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
