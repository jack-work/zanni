import { canRecord, micFault, type Media } from "./mic";
import { Reader, type Playback } from "./handsfree-say";

export const QUEUE_FRAMES = 50;
export const READY_WAIT_MS = 10000;
export const DRAIN_MS = 1000;
export const MAYBE_SENT = "Hands-free stopped. Your last words may or may not have been sent; check the transcript before sending them again.";
export const STALL_MS = 1500;

export type HandsFreeState = "unsupported" | "off" | "asking" | "listening" | "speaking" | "muted";

export type EndReason = "stop" | "cancel" | "figaro" | "unmount" | "signed-out" | "pagehide" | "hidden" | "interrupted" | "server" | "drop" | "silent" | "mic";

export interface StopRule {
  readonly text: string;
  readonly source: "form" | "default";
}

export interface HandsFreeSnapshot {
  readonly state: HandsFreeState;
  readonly msg: number;
  readonly preview: string;
  readonly note: string;
  readonly stop: StopRule | null;
  readonly end: EndReason | "";
  readonly ends: number;
  readonly sending: boolean;
  readonly tailMs: number;
}

export interface SocketLike {
  binaryType: string;
  readonly readyState: number;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev?: { code?: number; reason?: string }) => void) | null;
  onerror: (() => void) | null;
  send(data: string | ArrayBuffer): void;
  close(code?: number): void;
}

export interface Capture {
  stop(): void;
}

export interface AudioLike {
  readonly state?: string;
  close(): Promise<void> | void;
  addEventListener?(type: "statechange", fn: () => void): void;
}

export interface HandsFreeDeps {
  readonly media: Media;
  openAudio(): AudioLike | null;
  openPlayback(): Playback | null;
  openSay(target: string): SocketLike;
  open(target: string): SocketLike;
  capture(stream: MediaStream, onFrame: (pcm: ArrayBuffer, level: number) => void, audio: AudioLike | null): Promise<Capture>;
  watch(exit: (reason: EndReason) => void): () => void;
  recording(on: boolean): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  now(): number;
}

export interface HandsFreeSink {
  sent(msg: number, text: string): void;
  keep(text: string): void;
}

export function handsFreeSocketUrl(sttUrl: string, target: string, language: string, base: string = document.baseURI): URL {
  const lang = /^[a-z]{2,3}(-[A-Z]{2})?$/.test(language) ? language : "en-US";
  const u = new URL(sttUrl.replace(/\/$/, "") + "/handsfree", base);
  u.protocol = u.protocol === "https:" ? "wss:" : u.protocol === "http:" ? "ws:" : u.protocol;
  u.searchParams.set("aria", target);
  u.searchParams.set("lang", lang);
  return u;
}

export function handsFreeSayUrl(sttUrl: string, target: string, base: string = document.baseURI): URL {
  const aria = target.slice(target.indexOf("/") + 1);
  const u = new URL(sttUrl.replace(/\/$/, "") + "/../audio/" + encodeURIComponent(aria), base);
  u.protocol = u.protocol === "https:" ? "wss:" : u.protocol === "http:" ? "ws:" : u.protocol;
  u.searchParams.set("follow", "say");
  return u;
}

export function handsFreeFault(code: string, text: string): string {
  switch (code) {
    case "busy":
      return "Hands-free is busy. Try again in a moment.";
    case "idle":
      return "Hands-free stopped: no sound for a while.";
    case "too-long":
      return "Hands-free stopped at the length limit.";
    case "bad-request":
      return "Hands-free refused this request.";
    case "bad-aria":
      return "Hands-free was given a wrong address for this figaro. Open the figaro again and retry.";
    case "stop":
      return "Hands-free could not read this figaro's stop rule.";
    case "silent":
      return "Hands-free got no answer from the server and stopped.";
    case "interrupted":
      return "Hands-free stopped: the microphone was interrupted.";
    case "send":
      return "The figaro did not take the message; it is in the box.";
    case "send-unknown":
      return "This may have been sent. Check the transcript before sending it again.";
    case "decide":
      return "Hands-free could not tell when you finished; it stopped.";
    case "speech":
    case "unreachable":
      return "Hands-free is not available right now.";
    default:
      return "Hands-free failed: " + (text || code);
  }
}

type ServerFrame = { type?: unknown; msg?: unknown; text?: unknown; code?: unknown; kept?: unknown; stop?: unknown; source?: unknown };

const LEAVING = new Set<EndReason>(["stop", "figaro", "unmount", "signed-out", "pagehide", "hidden"]);

const OFF: HandsFreeSnapshot = { state: "off", msg: 0, preview: "", note: "", stop: null, end: "", ends: 0, sending: false, tailMs: 0 };

function stopRule(text: unknown, source: unknown): StopRule | null {
  if (typeof text !== "string" || !text.trim()) return null;
  return { text: text.trim(), source: source === "form" ? "form" : "default" };
}

class Session {
  stream: MediaStream | null = null;
  capture: Capture | null = null;
  socket: SocketLike | null = null;
  queue: ArrayBuffer[] = [];
  waiting: unknown = undefined;
  stall: unknown = undefined;
  lastFrame = 0;
  ready = false;
  capturing = false;
  sentUpTo = 0;
  ended = false;
  canSpeak = false;
  silent = false;
  reader: Reader | null = null;
  unwatch: () => void = () => {};
  muted = false;
  constructor(readonly target: string, readonly sink: HandsFreeSink, public audio: AudioLike | null) {}
}

export class HandsFree {
  private current: HandsFreeSnapshot;
  private session: Session | null = null;
  private readonly listeners = new Set<(s: HandsFreeSnapshot) => void>();

  constructor(private readonly deps: HandsFreeDeps) {
    this.current = canRecord(deps.media) ? OFF : { ...OFF, state: "unsupported" };
  }

  snapshot(): HandsFreeSnapshot {
    return this.current;
  }

  subscribe(fn: (s: HandsFreeSnapshot) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  on(target: string, sink: HandsFreeSink): void {
    if (this.current.state !== "off" || this.session) return;
    const devices = this.deps.media.devices;
    if (!devices) return;
    this.deps.recording(true);
    const s = new Session(target, sink, this.deps.openAudio());
    this.session = s;
    const playback = this.deps.openPlayback();
    if (playback) {
      s.reader = new Reader({ playback, openSay: () => this.deps.openSay(target), setTimeout: (fn, ms) => this.deps.setTimeout(fn, ms), clearTimeout: (id) => this.deps.clearTimeout(id) }, {
        speaking: (turn) => this.speaking(s, turn),
        quiet: (clipped) => this.quiet(s, clipped),
      });
    }
    this.set({ ...OFF, state: "asking", msg: 1, ends: 0 });
    s.unwatch = this.deps.watch((reason) => this.dispose(reason));
    this.startMic(s, true);
  }

  mute(): void {
    const s = this.session;
    if (!s || s.ended || s.muted || !s.capturing) return;
    s.muted = true;
    s.capturing = false;
    this.deps.clearTimeout(s.stall);
    s.capture?.stop();
    s.capture = null;
    s.stream?.getTracks().forEach((t) => t.stop());
    s.stream = null;
    const audio = s.audio;
    s.audio = null;
    void Promise.resolve(audio?.close()).catch(() => {});
    const sock = s.socket;
    if (sock && sock.readyState === 1) sock.send(JSON.stringify({ type: "mute" }));
    this.patch({ state: "muted" });
  }

  unmute(): void {
    const s = this.session;
    if (!s || s.ended || !s.muted || s.audio) return;
    s.audio = this.deps.openAudio();
    this.startMic(s, false);
  }

  private startMic(s: Session, first: boolean): void {
    const devices = this.deps.media.devices;
    if (!devices) return;
    const audio = s.audio;
    audio?.addEventListener?.("statechange", () => {
      const st = audio.state;
      if (s.audio === audio && s.capturing && st !== "running" && st !== "closed") this.interrupted(s);
    });
    devices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }).then((stream) => {
      if (s.ended || s.audio !== audio) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      s.stream = stream;
      for (const t of stream.getTracks()) {
        const cut = () => {
          if (s.stream === stream) this.interrupted(s);
        };
        t.addEventListener?.("ended", cut);
        t.addEventListener?.("mute", cut);
      }
      if (first) this.connect(s);
      return this.deps.capture(stream, (pcm, level) => this.frame(s, pcm, level), audio).then((cap) => {
        if (s.ended || s.audio !== audio) {
          cap.stop();
          return;
        }
        s.capture = cap;
        s.capturing = true;
        s.lastFrame = this.deps.now();
        this.watchStall(s);
        if (first) this.listening(s);
        else {
          s.muted = false;
          const sock = s.socket;
          if (sock && sock.readyState === 1) sock.send(JSON.stringify({ type: "unmute" }));
          this.patch({ state: s.reader?.reading ? "speaking" : "listening" });
        }
      });
    }).catch((err: unknown) => {
      if (s === this.session && !s.ended) this.dispose("mic", micFault(err));
    });
  }

  off(): void {
    this.dispose("stop");
  }

  cancel(): void {
    const s = this.session;
    if (s?.socket && s.socket.readyState === 1) s.socket.send(JSON.stringify({ type: "cancel" }));
    this.dispose("cancel", "", "");
  }

  clear(): void {
    const s = this.session;
    if (!s || (this.current.state !== "listening" && this.current.state !== "muted")) return;
    if (s.socket && s.socket.readyState === 1) s.socket.send(JSON.stringify({ type: "clear" }));
    this.patch({ msg: this.current.msg + 1, preview: "" });
  }

  speak(turn: number): void {
    const s = this.session;
    if (s && s.canSpeak && s.reader && !s.ended) s.reader.speak(turn);
  }

  stopReading(): void {
    this.session?.reader?.stopReading();
  }

  dispose(reason: EndReason, note = "", kept?: string): void {
    const s = this.session;
    if (!s || s.ended) return;
    s.ended = true;
    this.session = null;
    s.capturing = false;
    this.deps.clearTimeout(s.waiting);
    this.deps.clearTimeout(s.stall);
    s.unwatch();
    s.reader?.dispose();
    s.capture?.stop();
    s.capture = null;
    s.stream?.getTracks().forEach((t) => t.stop());
    s.stream = null;
    void Promise.resolve(s.audio?.close()).catch(() => {});
    const sock = s.socket;
    s.socket = null;
    s.queue = [];
    this.deps.recording(false);
    const msg = this.current.msg;
    const text = (kept ?? this.current.preview).trim();
    this.set({ ...OFF, note, end: reason, ends: this.current.ends + 1 });
    if (sock && sock.readyState === 1 && LEAVING.has(reason)) this.drain(s, sock, msg, text);
    else {
      if (sock) {
        sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null;
        sock.close(1000);
      }
      if (text) s.sink.keep(text);
    }
  }

  private drain(s: Session, sock: SocketLike, msg: number, preview: string): void {
    let left = preview;
    let done = false;
    const finish = (text: string, note = "") => {
      if (done) return;
      done = true;
      this.deps.clearTimeout(timer);
      sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null;
      sock.close(1000);
      if (text.trim()) s.sink.keep(text.trim());
      if (note && !this.session && this.current.state === "off") this.patch({ note });
    };
    const unknown = () => (left.trim() ? MAYBE_SENT : "");
    sock.onopen = null;
    sock.onmessage = (ev) => {
      if (typeof ev.data !== "string") return;
      let f: ServerFrame;
      try {
        f = JSON.parse(ev.data) as ServerFrame;
      } catch {
        return;
      }
      const n = typeof f.msg === "number" ? f.msg : 0;
      const text = typeof f.text === "string" ? f.text : "";
      if (f.type === "sent" && n > s.sentUpTo) {
        s.sentUpTo = n;
        s.sink.sent(n, text.trim());
        if (n >= msg) left = "";
      } else if (f.type === "done") finish(text);
      else if (f.type === "error") finish(typeof f.kept === "string" ? f.kept : left, handsFreeFault(typeof f.code === "string" ? f.code : "", text));
    };
    sock.onclose = () => finish(left, unknown());
    sock.onerror = () => {};
    sock.send(JSON.stringify({ type: "end" }));
    const timer = this.deps.setTimeout(() => finish(left, unknown()), DRAIN_MS);
  }

  private set(next: HandsFreeSnapshot): void {
    this.current = next;
    for (const fn of [...this.listeners]) fn(next);
  }

  private patch(p: Partial<HandsFreeSnapshot>): void {
    this.set({ ...this.current, ...p });
  }

  private flush(s: Session): void {
    const sock = s.socket;
    if (!sock || sock.readyState !== 1) return;
    for (const frame of s.queue.splice(0)) sock.send(frame);
  }

  private interrupted(s: Session): void {
    if (s === this.session && !s.ended) this.dispose("interrupted", handsFreeFault("interrupted", ""));
  }

  private watchStall(s: Session): void {
    s.stall = this.deps.setTimeout(() => {
      if (s.ended) return;
      if (this.deps.now() - s.lastFrame >= STALL_MS) this.interrupted(s);
      else this.watchStall(s);
    }, STALL_MS);
  }

  private speaking(s: Session, turn: number): void {
    if (s.ended) return;
    s.silent = true;
    const sock = s.socket;
    if (sock && sock.readyState === 1) sock.send(JSON.stringify({ type: "speaking", turn }));
    if (!s.muted) this.patch({ state: "speaking" });
  }

  private quiet(s: Session, clipped: number): void {
    if (s.ended) return;
    s.silent = false;
    const sock = s.socket;
    if (sock && sock.readyState === 1) sock.send(JSON.stringify({ type: "quiet", clipped_ms: clipped }));
    this.patch({ state: s.muted ? "muted" : "listening", note: clipped > 0 ? "You started before the tick; the first words were not heard." : this.current.note, tailMs: s.reader?.tailMs ?? 0 });
  }

  private frame(s: Session, pcm: ArrayBuffer, level = 0): void {
    if (s.ended || !s.capturing) return;
    s.lastFrame = this.deps.now();
    s.reader?.level(level);
    if (s.silent) pcm = new ArrayBuffer(pcm.byteLength);
    const sock = s.socket;
    if (sock && sock.readyState === 1) sock.send(pcm);
    else {
      s.queue.push(pcm);
      if (s.queue.length > QUEUE_FRAMES) s.queue.shift();
    }
  }

  private connect(s: Session): void {
    const socket = this.deps.open(s.target);
    socket.binaryType = "arraybuffer";
    s.socket = socket;
    socket.onopen = () => {
      if (!s.ended) this.flush(s);
    };
    socket.onmessage = (ev) => {
      if (!s.ended) this.receive(s, ev.data);
    };
    socket.onclose = (ev) => {
      if (s.ended) return;
      const reason = ev?.reason ?? "";
      const lost = this.current.preview.trim() ? "Hands-free lost its connection. Your last words may or may not have been sent; check the transcript before sending them again." : "Hands-free lost its connection.";
      this.dispose("drop", /^[a-z][a-z0-9-]{0,31}$/.test(reason) && reason !== "client" ? handsFreeFault(reason, "") : lost);
    };
    socket.onerror = () => {};
    s.waiting = this.deps.setTimeout(() => {
      if (!s.ended && !s.ready) this.dispose("silent", handsFreeFault("silent", ""));
    }, READY_WAIT_MS);
  }

  private listening(s: Session): void {
    if (!s.ready || !s.capturing || this.current.state !== "asking") return;
    this.patch({ state: "listening", tailMs: s.reader?.tailMs ?? 0 });
    if (s.canSpeak) s.reader?.calibrate();
  }

  private receive(s: Session, raw: unknown): void {
    if (typeof raw !== "string") return;
    let f: ServerFrame;
    try {
      f = JSON.parse(raw) as ServerFrame;
    } catch {
      return;
    }
    const msg = typeof f.msg === "number" && Number.isInteger(f.msg) ? f.msg : 0;
    const text = typeof f.text === "string" ? f.text.trim() : "";
    switch (f.type) {
      case "ready": {
        const rule = f.stop && typeof f.stop === "object" ? (f.stop as { text?: unknown; source?: unknown }) : {};
        s.ready = true;
        s.canSpeak = (f as { speaking?: unknown }).speaking === true;
        this.deps.clearTimeout(s.waiting);
        this.patch({ stop: stopRule(rule.text, rule.source) });
        this.listening(s);
        return;
      }
      case "stop":
        this.patch({ stop: stopRule(f.text, f.source) });
        return;
      case "partial":
        if (msg < this.current.msg) return;
        this.patch({ msg, preview: text, sending: false });
        return;
      case "sending":
        if (msg >= this.current.msg) this.patch({ sending: true });
        return;
      case "dropped": {
        const n = typeof (f as { words?: unknown }).words === "number" ? (f as { words: number }).words : 0;
        if (n > 0) this.patch({ note: n === 1 ? "1 word said during the reply was not kept." : n + " words said during the reply were not kept." });
        return;
      }
      case "sent":
        if (msg <= s.sentUpTo) return;
        s.sentUpTo = msg;
        s.sink.sent(msg, text);
        if (msg >= this.current.msg) this.patch({ msg: msg + 1, preview: "", sending: false });
        return;
      case "done":
        this.dispose("server", "", text);
        return;
      case "error":
        this.dispose("server", handsFreeFault(typeof f.code === "string" ? f.code : "", text), typeof f.kept === "string" ? f.kept : undefined);
        return;
    }
  }
}
