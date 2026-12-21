export interface AudioSpy {
  sounding: number;
  writes: string[];
  made: { state: string }[];
  contexts: number;
  elements: number;
  mics: number;
  denyMic: boolean;
  failCapture: boolean;
  reset(): void;
}

export const spy: AudioSpy = {
  sounding: 0,
  writes: [],
  made: [],
  contexts: 0,
  elements: 0,
  mics: 0,
  denyMic: true,
  failCapture: false,
  reset() {
    this.writes = [];
    this.contexts = 0;
    this.elements = 0;
    this.mics = 0;
    audios.length = 0;
    platform.current = "auto";
  },
};

const platform = { current: "auto" };

Object.defineProperty(navigator, "audioSession", {
  configurable: true,
  value: {
    get type() {
      return platform.current;
    },
    set type(v: string) {
      spy.writes.push(v);
      platform.current = v;
    },
  },
});

class SpyAudioContext {
  state = "suspended";
  currentTime = 0;
  sampleRate = 24000;
  destination = {};
  constructor() {
    spy.contexts++;
    spy.made.push(this);
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  suspend() {
    this.state = "suspended";
    return Promise.resolve();
  }
  close() {
    this.state = "closed";
    return Promise.resolve();
  }
  baseLatency = 0;
  outputLatency = 0;
  audioWorklet = { addModule: () => (spy.failCapture ? Promise.reject(Object.assign(new Error("worklet"), { name: "AbortError" })) : Promise.resolve()) };
  createGain() {
    return { gain: { value: 1 }, connect() {}, disconnect() {} };
  }
  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { duration: length / this.sampleRate, getChannelData: () => data };
  }
  createBufferSource() {
    const ctx = this;
    const ended: (() => void)[] = [];
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      spy.sounding--;
      ended.forEach((fn) => fn());
    };
    return {
      buffer: null,
      connect() {},
      start() {
        spy.sounding++;
      },
      stop() {
        const fire = () => (ctx.state === "running" ? end() : setTimeout(fire, 5));
        setTimeout(fire, 0);
      },
      addEventListener(type: string, fn: () => void) {
        if (type === "ended") ended.push(fn);
      },
    };
  }
  createMediaStreamSource() {
    return { connect() {}, disconnect() {} };
  }
  addEventListener() {}
  removeEventListener() {}
}

const w = window as unknown as Record<string, unknown>;
w.AudioContext = SpyAudioContext;
w.AudioWorkletNode = class {
  port = { onmessage: null };
  connect() {}
  disconnect() {}
};
w.webkitAudioContext = SpyAudioContext;

export const audios: HTMLAudioElement[] = [];
const makeElement = Document.prototype.createElement;
Document.prototype.createElement = function (this: Document, tag: string, opts?: ElementCreationOptions) {
  const el = makeElement.call(this, tag, opts);
  if (String(tag).toLowerCase() === "audio") {
    spy.elements++;
    audios.push(el as HTMLAudioElement);
  }
  return el;
} as typeof Document.prototype.createElement;

const NativeAudio = window.Audio;
w.Audio = function (src?: string) {
  spy.elements++;
  return new NativeAudio(src);
};

Object.defineProperty(navigator, "mediaDevices", {
  configurable: true,
  value: {
    getUserMedia() {
      spy.mics++;
      return spy.denyMic
        ? Promise.reject(Object.assign(new Error("denied"), { name: "NotAllowedError" }))
        : Promise.resolve({ getTracks: () => [] });
    },
  },
});


export class SpeechSocket {
  static open: SpeechSocket[] = [];
  readyState = 0;
  binaryType = "blob";
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  private on: Record<string, ((ev: unknown) => void)[]> = {};
  constructor(readonly url: string) {
    SpeechSocket.open.push(this);
    setTimeout(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.fire("open", {});
      this.text({ type: "ready", input: true });
    }, 0);
  }
  addEventListener(type: string, fn: (ev: unknown) => void) {
    (this.on[type] ??= []).push(fn);
  }
  removeEventListener(type: string, fn: (ev: unknown) => void) {
    this.on[type] = (this.on[type] ?? []).filter((f) => f !== fn);
  }
  send() {}
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    SpeechSocket.open = SpeechSocket.open.filter((s) => s !== this);
    this.fire("close", { code: 1000 });
  }
  fire(type: string, ev: unknown) {
    for (const fn of this.on[type] ?? []) fn(ev);
    const prop = { open: this.onopen, message: this.onmessage, close: this.onclose, error: this.onerror }[type];
    prop?.call(this, ev);
  }
  text(o: unknown) {
    this.fire("message", { data: JSON.stringify(o) });
  }
  pcm(bytes: number) {
    this.fire("message", { data: new ArrayBuffer(bytes) });
  }
}
w.WebSocket = SpeechSocket;
