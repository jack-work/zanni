(() => {
  let rig = {};
  try {
    rig = JSON.parse(new URLSearchParams(location.search).get('rig') || '{}');
  } catch (e) {
    rig = {};
  }
  const plan = rig.mic || [{}];
  window.__tracks = [];
  window.__played = [];
  window.__types = [];
  window.__asks = 0;
  window.__realMedia = 0;
  window.__hfs = [];
  window.__ac = [];

  let type = 'auto';
  Object.defineProperty(navigator, 'audioSession', {
    configurable: true,
    value: Object.defineProperty({}, 'type', {
      get: () => type,
      set: (v) => { type = v; window.__types.push([v, Date.now()]); },
    }),
  });

  const Socket = window.WebSocket;
  window.WebSocket = function (url, p) {
    const ws = p === undefined ? new Socket(url) : new Socket(url, p);
    if (/stt\/handsfree/.test(String(url)) && !/reply_stream=probe/.test(String(url))) window.__hfs.push(ws);
    return ws;
  };
  window.WebSocket.prototype = Socket.prototype;
  Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });

  const later = (ms, fn) => (ms > 0 ? setTimeout(fn, ms) : fn());

  class FakeTrack extends EventTarget {
    constructor(label) {
      super();
      this.kind = 'audio';
      this.label = label;
      this.readyState = 'live';
    }
    stop() { this.readyState = 'ended'; }
    end() {
      if (this.readyState === 'ended') return;
      this.readyState = 'ended';
      this.dispatchEvent(new Event('ended'));
    }
  }

  const fake = rig.audio === 'fake';
  const RealCtx = window.AudioContext || window.webkitAudioContext;

  function realStream(label) {
    const ctx = new RealCtx();
    const tone = ctx.createOscillator();
    const out = ctx.createMediaStreamDestination();
    tone.frequency.value = 220;
    tone.connect(out);
    tone.start();
    const t = out.stream.getAudioTracks()[0];
    t.end = () => { if (t.readyState === 'ended') return; t.stop(); t.dispatchEvent(new Event('ended')); };
    t.fakeLabel = label;
    return out.stream;
  }

  function fakeStream(label) {
    const t = new FakeTrack(label);
    return { getTracks: () => [t], getAudioTracks: () => [t], active: true };
  }

  const getUserMedia = () => {
    const i = window.__asks++;
    const step = plan[Math.min(i, plan.length - 1)] || {};
    return new Promise((resolve, reject) => later(step.delay || 0, () => {
      if (step.deny) { reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })); return; }
      const stream = fake ? fakeStream(step.label || 'A') : realStream(step.label || 'A');
      const t = stream.getTracks()[0];
      window.__tracks.push(t);
      if (step.endAfter) setTimeout(() => t.end(), step.endAfter);
      resolve(stream);
    }));
  };
  window.__endTracks = () => window.__tracks.forEach((t) => t.readyState === 'live' && t.end());
  if (window.MediaDevices) Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { value: getUserMedia, configurable: true, writable: true });
  if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });

  if (!fake) {
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) {
      this.addEventListener('ended', () => window.__played.push(Date.now()));
      return start.apply(this, a);
    };
    const Made = RealCtx;
    const Wrapped = function (opts) {
      const ctx = new Made(opts);
      window.__ac.push(ctx);
      return ctx;
    };
    Wrapped.prototype = Made.prototype;
    window.AudioContext = Wrapped;
    return;
  }

  class Param {
    constructor(v) { this.value = v; }
    setValueAtTime() {}
    linearRampToValueAtTime() {}
    exponentialRampToValueAtTime() {}
  }

  class Node {
    constructor(ctx) { this.context = ctx; }
    connect(to) { if (to && to.feed) to.feed(this); return to; }
    disconnect() { if (this.fed) this.fed.unfeed(); }
  }

  class Source extends Node {
    constructor(ctx, kind) {
      super(ctx);
      this.kind = kind;
      this.onended = null;
      this.timer = 0;
      this.done = false;
      this.listeners = [];
    }
    addEventListener(t, fn) { if (t === 'ended') this.listeners.push(fn); }
    start(at) { this.startAt = at || 0; }
    stop(at) {
      if (this.done) return;
      clearTimeout(this.timer);
      const ms = Math.max(0, ((at === undefined ? 0 : at) - this.context.currentTime) * 1000);
      this.timer = setTimeout(() => this.finish(), ms);
    }
    finish() {
      if (this.done) return;
      this.done = true;
      if (this.kind === 'buffer') window.__played.push(Date.now());
      if (this.onended) this.onended();
      this.listeners.forEach((fn) => fn());
    }
  }

  class Worklet extends Node {
    constructor(ctx) {
      super(ctx);
      this.port = { onmessage: null };
      this.timer = 0;
    }
    feed(src) {
      src.fed = this;
      const tracks = src.stream && src.stream.getTracks ? src.stream.getTracks() : [];
      clearInterval(this.timer);
      this.timer = setInterval(() => {
        if (this.context.state !== 'running' || !this.port.onmessage) return;
        const live = tracks.some((t) => t.readyState === 'live');
        const pcm = new Int16Array(640);
        if (live) for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(6000 * Math.sin(i / 7));
        this.port.onmessage({ data: { pcm: pcm.buffer, level: live ? 0.2 : 0 } });
      }, 40);
    }
    unfeed() { clearInterval(this.timer); }
    disconnect() { clearInterval(this.timer); }
  }

  class FakeContext extends EventTarget {
    constructor() {
      super();
      this.state = 'running';
      this.sampleRate = 48000;
      this.outputLatency = 0.01;
      this.baseLatency = 0.005;
      this.t0 = performance.now();
      this.destination = new Node(this);
      this.audioWorklet = { addModule: () => Promise.resolve() };
      window.__ac.push(this);
      fakes.push(this);
    }
    get currentTime() { return (performance.now() - this.t0) / 1000; }
    resume() { return Promise.resolve(); }
    close() {
      if (this.state !== 'closed') { this.state = 'closed'; this.dispatchEvent(new Event('statechange')); }
      return Promise.resolve();
    }
    createGain() { const n = new Node(this); n.gain = new Param(1); return n; }
    createBuffer(_ch, len, rate) { const d = new Float32Array(len); return { duration: len / rate, length: len, getChannelData: () => d }; }
    createBufferSource() { return new Source(this, 'buffer'); }
    createOscillator() { const s = new Source(this, 'tone'); s.frequency = new Param(440); return s; }
    createMediaStreamSource(stream) { const n = new Node(this); n.stream = stream; return n; }
  }

  const fakes = [];
  window.__fakeAudio = () => ({ made: fakes.length, open: fakes.filter((c) => c.state !== 'closed').length, running: fakes.filter((c) => c.state === 'running').length });
  window.AudioContext = FakeContext;
  window.webkitAudioContext = FakeContext;
  HTMLMediaElement.prototype.play = function () {
    window.__realMedia++;
    return Promise.reject(new DOMException('media playback is refused under the fake engine', 'NotAllowedError'));
  };
  window.AudioWorkletNode = function (ctx) { return new Worklet(ctx); };
})();
