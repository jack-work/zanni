(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.zanni = root.zanni || {};
    root.zanni.figchatSpeech = api;
    root.figchatSpeech = api;
  }
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  var FORMAT = { format: 'pcm', rate: 24000, bits: 16, channels: 1 };
  var SENTENCE = /[.!?\u2026]+["')\]]*(?:\s|$)|\n/;

  function sine(seconds, hz) {
    var n = Math.max(1, Math.round(seconds * FORMAT.rate)), out = new Int16Array(n), phase = 0;
    for (var i = 0; i < n; i++) {
      var t = i / n;
      phase += 2 * Math.PI * (hz + 120 * t) / FORMAT.rate;
      var edge = Math.min(1, i / 240, (n - 1 - i) / 240);
      out[i] = Math.round(Math.sin(phase) * 0.22 * edge * 32767);
    }
    return out.buffer;
  }

  function seconds(text) {
    var words = (String(text).match(/\S+/g) || []).length;
    return Math.max(0.3, Math.min(4, words * 0.12));
  }

  function chunks(text) {
    var all = new Uint8Array(sine(seconds(text), 300 + (String(text).length % 7) * 40));
    var size = 4800, out = [];
    for (var at = 0; at < all.length; at += size) {
      out.push(all.slice(at, Math.min(all.length, at + size)).buffer);
    }
    return out;
  }

  function sentences(text, from) {
    var rest = text.slice(from), m = SENTENCE.exec(rest);
    return m ? from + m.index + m[0].length : -1;
  }

  function keyOf(store, aria, turn) { return store + '/' + aria + ':' + turn + '/out'; }

  function parseFrame(raw) {
    var f;
    try { f = JSON.parse(raw); } catch (e) { return null; }
    return f && typeof f.type === 'string' ? f : null;
  }

  function none() {
    var quiet = function () {};
    return {
      open: function () { return { voice: quiet, cancel: quiet, close: quiet }; }
    };
  }

  function mock(opts) {
    opts = opts || {};
    var gap = opts.gap == null ? 20 : opts.gap;
    var store = opts.store || 'mock';
    var schedule = opts.setTimeout || function (f, ms) { return setTimeout(f, ms); };
    var spoken = [];
    return {
      spoken: spoken,
      open: function (ctx, h) {
        var on = false, closed = false, turns = {}, queue = [], busy = false;
        function pump() {
          if (busy || closed) return;
          var job = queue.shift();
          if (!job) return;
          busy = true;
          job(function () { busy = false; schedule(pump, 0); });
        }
        function key(t) { return keyOf(store, ctx.aria, t.turn); }
        function speak(t, node, cursor, text) {
          var list = chunks(text);
          queue.push(function (done) {
            if (closed || t.cancelled) { done(); return; }
            if (!t.started) {
              t.started = true;
              h.start({
                aria: ctx.aria, turn: t.turn, key: key(t),
                format: FORMAT.format, rate: FORMAT.rate, bits: FORMAT.bits,
                channels: FORMAT.channels,
                node: node, cursor: cursor
              });
            }
            var i = 0;
            (function next() {
              if (closed || t.cancelled) { done(); return; }
              if (i >= list.length) { done(); return; }
              var pcm = list[i++];
              h.chunk({
                aria: ctx.aria, turn: t.turn, node: node, cursor: cursor,
                offset: t.offset, bytes: pcm.byteLength, pcm: pcm
              });
              t.offset += pcm.byteLength;
              schedule(next, gap);
            }());
          });
          pump();
        }
        function finish(t) {
          queue.push(function (done) {
            if (!closed && !t.cancelled && t.started) {
              h.end({ aria: ctx.aria, turn: t.turn, key: key(t) });
            }
            done();
          });
          pump();
        }
        var baseline = null;
        function say(t, node, text) {
          spoken.push({ aria: ctx.aria, turn: t.turn, node: node, text: text });
          speak(t, node, t.turn + '.' + (node + 1), text);
        }
        function feed(t, it, settled) {
          var text = it.text || '', fed = t.fed[it.node] || 0;
          if (!on) { t.fed[it.node] = text.length; return; }
          for (;;) {
            var cut = sentences(text, fed);
            if (cut < 0) break;
            var piece = text.slice(fed, cut).trim();
            fed = cut;
            if (piece) say(t, it.node, piece);
          }
          if (settled && fed < text.length) {
            var tail = text.slice(fed).trim();
            fed = text.length;
            if (tail) say(t, it.node, tail);
          }
          t.fed[it.node] = fed;
        }
        var off = ctx.watch(function (models) {
          if (closed) return;
          if (!baseline) { baseline = {}; models.forEach(function (m) { baseline[m.turn] = 1; }); }
          models.forEach(function (m) {
            if (baseline[m.turn]) return;
            var t = turns[m.turn] || (turns[m.turn] = {
              turn: m.turn, fed: {}, offset: 0, started: false, cancelled: false, ended: false
            });
            if (t.ended) return;
            var over = !m.open;
            m.items.forEach(function (it) { if (it.kind === 'prose') feed(t, it, over); });
            if (!over) return;
            t.ended = true;
            if (m.end && (m.end.kind === 'error' || m.end.text === 'interrupted')) {
              t.cancelled = true;
              if (t.started) {
                h.cancel({ aria: ctx.aria, turn: t.turn, key: key(t), why: 'interrupt' });
              }
            } else finish(t);
          });
        });
        h.ready && h.ready({ aria: ctx.aria, store: store });
        return {
          voice: function (v) {
            on = !!v;
            if (on) return;
            Object.keys(turns).forEach(function (k) {
              var t = turns[k];
              if (!t.started || t.cancelled || t.ended) return;
              t.cancelled = true;
              h.cancel({ aria: ctx.aria, turn: t.turn, key: key(t), why: 'client' });
            });
          },
          cancel: function () {
            Object.keys(turns).forEach(function (k) { turns[k].cancelled = true; });
          },
          close: function () { closed = true; off(); }
        };
      }
    };
  }

  var RELAYED = {
    'audio.start': 'start', 'audio.end': 'end', 'audio.cancel': 'cancel',
    'audio.stored': 'stored', error: 'error'
  };

  function gateway(opts) {
    opts = opts || {};
    var win = opts.window || root;
    var Socket = opts.WebSocket || (win && win.WebSocket);
    var base = opts.url || 'audio';
    var wait = opts.backoff || function (n) { return Math.min(10000, 500 * Math.pow(2, n)); };
    var timers = {
      set: opts.setTimeout || function (f, ms) { return win.setTimeout(f, ms); },
      clear: opts.clearTimeout || function (t) { win.clearTimeout(t); }
    };
    function urlFor(aria, sayOnly) {
      var root = base.replace(/\/$/, '') + '/' + encodeURIComponent(aria);
      var u = new URL(root, opts.base || win.document.baseURI);
      if (sayOnly) u.searchParams.set('follow', 'say');
      if (opts.session) {
        var session = typeof opts.session === 'function' ? opts.session() : opts.session;
        u.searchParams.set('session', session);
      }
      u.protocol = u.protocol === 'https:' ? 'wss:' : u.protocol === 'http:' ? 'ws:' : u.protocol;
      return u.href;
    }
    return {
      open: function (ctx, h) {
        var sock = null, on = false, closed = false, attempts = 0, timer = 0;
        var pending = null, asks = [], ready = false, inputReady = false;
        var voiceOn = false, sayOnly = false;
        function writeAsk(s, ask) {
          try { s.send(JSON.stringify(ask)); } catch (e) {}
        }
        function flushAsks(s) {
          var waiting = [];
          asks.splice(0).forEach(function (ask) {
            if (ask.source !== 'input') { writeAsk(s, ask); return; }
            if (!ready) { waiting.push(ask); return; }
            if (inputReady) { writeAsk(s, ask); return; }
            var denied = Object.assign({ aria: ctx.aria, code: 'unsupported', text: '' }, ask);
            if (h.error) h.error(denied);
          });
          asks = waiting;
        }
        function sendCancel(target) {
          asks = target ? asks.filter(function (ask) {
            return ask.turn !== target.turn || ask.source !== target.source ||
              ask.from !== target.from || ask.part !== target.part;
          }) : [];
          if (target && target.source === 'input' && (!ready || !inputReady)) return;
          var frame = target ? Object.assign({ type: 'cancel' }, target) : { type: 'cancel' };
          if (sock) try { sock.send(JSON.stringify(frame)); } catch (e) {}
        }
        function dial() {
          if (closed || !on || sock) return;
          ready = false;
          inputReady = false;
          sayOnly = !voiceOn;
          var s = new Socket(urlFor(ctx.aria, sayOnly));
          s.binaryType = 'arraybuffer';
          sock = s;
          s.addEventListener('open', function () {
            if (closed || sock !== s) return;
            attempts = 0;
            flushAsks(s);
          });
          s.addEventListener('message', function (ev) {
            if (closed || sock !== s) return;
            if (typeof ev.data === 'string') {
              var f = parseFrame(ev.data);
              if (!f) return;
              if (f.type === 'ready') {
                ready = true;
                inputReady = f.input === true;
                if (h.ready) h.ready(f);
                flushAsks(s);
              }
              else if (f.type === 'audio.chunk') pending = f;
              else {
                var name = RELAYED[f.type];
                if (name && h[name]) h[name](Object.assign({ aria: ctx.aria }, f));
              }
            } else if (pending && ev.data instanceof ArrayBuffer && h.chunk) {
              var c = pending;
              pending = null;
              if (ev.data.byteLength % 2 === 0) {
                var chunk = {
                  aria: ctx.aria, turn: c.turn, node: c.node, chars: c.chars, cursor: c.cursor,
                  offset: c.offset, bytes: c.bytes, pcm: ev.data
                };
                if (c.source !== undefined) {
                  chunk.source = c.source;
                  chunk.from = c.from;
                  chunk.part = c.part;
                }
                h.chunk(chunk);
              }
            }
          });
          s.addEventListener('close', function () {
            if (sock !== s) return;
            sock = null;
            pending = null;
            ready = false;
            inputReady = false;
            if (h.disconnected) h.disconnected();
            if (closed || !on) return;
            timer = timers.set(dial, wait(attempts++));
          });
        }
        return {
          prepareInput: function () { on = true; dial(); },
          voice: function (v) {
            voiceOn = !!v;
            on = voiceOn;
            if (on && sock && sayOnly) {
              var old = sock;
              sock = null;
              ready = false;
              inputReady = false;
              if (h.disconnected) h.disconnected();
              old.close();
            }
            if (on) dial();
            else if (sock) {
              sendCancel();
              var stopped = sock;
              sock = null;
              ready = false;
              inputReady = false;
              if (h.disconnected) h.disconnected();
              stopped.close();
            }
          },
          cancel: sendCancel,
          say: function (turn, input) {
            var frame = { type: 'say', turn: turn };
            if (input) {
              frame.source = input.source;
              frame.from = input.from;
              frame.part = input.part;
            }
            asks.push(frame);
            on = true;
            if (sock && sock.readyState === 1) flushAsks(sock);
            else dial();
          },
          close: function () {
            closed = true;
            asks = [];
            pending = null;
            timers.clear(timer);
            if (sock) sock.close();
            sock = null;
          }
        };
      }
    };
  }

  return {
    FORMAT: FORMAT, mock: mock, none: none, gateway: gateway,
    chunks: chunks, seconds: seconds, sentences: sentences, keyOf: keyOf
  };
}));
