export interface AudioSpy {
  writes: string[];
  made: { state: string }[];
  contexts: number;
  elements: number;
  mics: number;
  denyMic: boolean;
  reset(): void;
}

export const spy: AudioSpy = {
  writes: [],
  made: [],
  contexts: 0,
  elements: 0,
  mics: 0,
  denyMic: true,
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
  createGain() {
    return { gain: { value: 1 }, connect() {}, disconnect() {} };
  }
  addEventListener() {}
  removeEventListener() {}
}

const w = window as unknown as Record<string, unknown>;
w.AudioContext = SpyAudioContext;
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

