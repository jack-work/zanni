import { canRecord, micFault, type CaptureInfo, type Media } from "../../speech";
import { Reader, type Playback } from "./handsfree-say";
import { NO_PROBE, guardProbe, type HandsFreeProbe, type StopReason, type UnsentReason } from "../telemetry/handsfree";

export const QUEUE_FRAMES = 50;
export const READY_WAIT_MS = 10000;
export const DRAIN_MS = 1000;
export const RESUME_WAIT_MS = 700;
const UNSENT_NOTES: Record<UnsentReason, string> = {
  ended: "Not sent: you stopped before it finished. The words are in the box.",
  no: "Not sent: it did not sound finished. The words are in the box.",
  "late-changed": "Not sent: you kept talking while it was being judged. The words are in the box.",
  muted: "Not sent: it was held while muted or while a reply played. The words are in the box.",
  "send-failed": "Not sent: it couldn't be handed to the figaro. The words are in the box.",
};

export function unsentNote(reason: unknown): string {
  return typeof reason === "string" && Object.hasOwn(UNSENT_NOTES, reason) ? UNSENT_NOTES[reason as UnsentReason] : "";
}

export const MAYBE_SENT = "Hands-free stopped. Your last words may or may not have been sent; check the transcript before sending them again.";
export const STALL_MS = 1500;

export type CaptureMode = "zero" | "release";
export type ReleaseGap = "mute" | "fill" | "retire";
export type ReplyStream = "fill" | "retire";

export interface CapturePlan {
  readonly capture: CaptureMode;
  readonly gap: ReleaseGap;
}

export const ZERO_PCM: CapturePlan = { capture: "zero", gap: "mute" };

export function replyStreamOf(plan: CapturePlan): ReplyStream | undefined {
  return plan.capture === "release" && plan.gap !== "mute" ? plan.gap : undefined;
}

export type SessionType = "play-and-record" | "playback" | "auto";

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
  readonly awaiting: string;
  readonly replyAfter: number;
  readonly capture: CapturePlan;
  readonly needsTap: boolean;
}

export interface SocketLike {
  binaryType: string;
  readonly readyState: number;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev?: { readonly code?: number; readonly reason?: string; readonly wasClean?: boolean }) => void) | null;
  onerror: (() => void) | null;
  send(data: string | ArrayBuffer): void;
  close(code?: number): void;
}

export interface Capture {
  stop(): void;
  readonly info?: CaptureInfo;
}

export interface AudioLike {
  readonly state?: string;
  close(): Promise<void> | void;
  resume?(): Promise<void> | void;
  suspend?(): Promise<void> | void;
  addEventListener?(type: "statechange", fn: () => void): void;
}

export interface HandsFreeDeps {
  readonly media: Media;
  openAudio(): AudioLike | null;
  openPlayback(): Playback | null;
  openSay(target: string): SocketLike;
  open(target: string, replyStream?: ReplyStream): SocketLike;
  capture(stream: MediaStream, onFrame: (pcm: ArrayBuffer, level: number) => void, audio: AudioLike | null): Promise<Capture>;
  watch(exit: (reason: EndReason) => void): () => void;
  audioSession(type: SessionType): void;
  refused?(code: string): void;
  unavailable?(plan: CapturePlan): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  now(): number;
  probe?(): HandsFreeProbe;
}

export interface HandsFreeSink {
  sent(msg: number, text: string): void;
  keep(text: string): void;
}

export function handsFreeSocketUrl(sttUrl: string, target: string, language: string, base: string = document.baseURI, replyStream?: ReplyStream): URL {
  const lang = /^[a-z]{2,3}(-[A-Z]{2})?$/.test(language) ? language : "en-US";
  const u = new URL(sttUrl.replace(/\/$/, "") + "/handsfree", base);
  u.protocol = u.protocol === "https:" ? "wss:" : u.protocol === "http:" ? "ws:" : u.protocol;
  u.searchParams.set("aria", target);
  u.searchParams.set("lang", lang);
  if (replyStream) u.searchParams.set("reply_stream", replyStream);
  return u;
}

export function handsFreeSayUrl(sttUrl: string, target: string, base: string = document.baseURI): URL {
  const aria = target.slice(target.indexOf("/") + 1);
  const u = new URL(sttUrl.replace(/\/$/, "") + "/../audio/" + encodeURIComponent(aria), base);
  u.protocol = u.protocol === "https:" ? "wss:" : u.protocol === "http:" ? "ws:" : u.protocol;
  u.searchParams.set("follow", "say");
  return u;
}

export const OFFER_WAIT_MS = 5000;
export const PROBE_STREAM = "probe";

function settleOn<T>(socket: SocketLike, wait: (fn: () => void, ms: number) => unknown, unwait: (id: unknown) => void, otherwise: T, read: (f: { type?: unknown; code?: unknown; text?: unknown; handsfree?: unknown }, done: (v: T) => void) => void): Promise<T> {
  return new Promise((resolve) => {
    let finished = false;
    const done = (v: T) => {
      if (finished) return;
      finished = true;
      unwait(timer);
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      socket.close(1000);
      resolve(v);
    };
    const timer = wait(() => done(otherwise), OFFER_WAIT_MS);
    socket.onmessage = (ev) => {
      if (typeof ev.data !== "string") return;
      try {
        read(JSON.parse(ev.data) as { type?: unknown; code?: unknown; text?: unknown; handsfree?: unknown }, done);
      } catch {
        return;
      }
    };
    socket.onclose = () => done(otherwise);
    socket.onerror = () => {};
  });
}

export function askSaid(socket: SocketLike, wait: (fn: () => void, ms: number) => unknown, unwait: (id: unknown) => void): Promise<boolean | undefined> {
  return settleOn<boolean | undefined>(socket, wait, unwait, undefined, (f, done) => {
    if (f.type === "ready") done(typeof f.handsfree === "boolean" ? f.handsfree : undefined);
  });
}

export function askUpgrade(socket: SocketLike, wait: (fn: () => void, ms: number) => unknown, unwait: (id: unknown) => void): Promise<boolean> {
  return settleOn(socket, wait, unwait, false, (f, done) => {
    if (f.type === "ready") {
      socket.send(JSON.stringify({ type: "cancel" }));
      done(false);
    } else if (f.type === "error") done(f.code === "bad-request" && typeof f.text === "string" && f.text.includes("reply_stream"));
  });
}

export async function probeHandsFree(openSay: () => SocketLike, openUpgrade: () => SocketLike, wait: (fn: () => void, ms: number) => unknown, unwait: (id: unknown) => void): Promise<boolean> {
  const said = await askSaid(openSay(), wait, unwait);
  if (said !== undefined) return said;
  return askUpgrade(openUpgrade(), wait, unwait);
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
    case "disabled":
      return "Hands-free is switched off on the server for now. Try again later.";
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

type ServerFrame = { type?: unknown; maybe_sent?: unknown; words?: unknown; late?: unknown; reason?: unknown; msg?: unknown; text?: unknown; code?: unknown; kept?: unknown; stop?: unknown; source?: unknown; threshold?: unknown; p?: unknown; ms?: unknown };

const UNKNOWN_CAPTURE: CaptureInfo = { kind: "worklet", mime: "pcm-s16le", sampleRate: 0, contextState: "unknown", recorderState: "none" };

function stopReasonOf(reason: EndReason, code: string): StopReason {
  switch (reason) {
    case "pagehide":
    case "hidden":
      return "hidden";
    case "drop":
      return "drop";
    case "mic":
    case "silent":
    case "interrupted":
      return "error";
    case "server":
      return code === "" ? "user" : code === "idle" ? "silence" : "error";
    default:
      return "user";
  }
}

const LEAVING = new Set<EndReason>(["stop", "figaro", "unmount", "signed-out", "pagehide", "hidden"]);

const OFF: HandsFreeSnapshot = { state: "off", msg: 0, preview: "", note: "", stop: null, end: "", ends: 0, sending: false, tailMs: 0, awaiting: "", replyAfter: -1, capture: ZERO_PCM, needsTap: false };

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
  unsent = "";
  threshold = 0.9;
  code = "";
  ended = false;
  canSpeak = false;
  silent = false;
  reader: Reader | null = null;
  unwatch: () => void = () => {};
  muted = false;
  released = false;
  gatewayMuted = false;
  muteSent = false;
  asking = false;
  claimed = false;
  gen = 0;
  constructor(readonly target: string, readonly sink: HandsFreeSink, public audio: AudioLike | null, readonly probe: HandsFreeProbe, public plan: CapturePlan) {}
}

export class HandsFree {
  private current: HandsFreeSnapshot;
  private session: Session | null = null;
  private latestSession: Session | null = null;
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

  on(target: string, sink: HandsFreeSink, replyAfter = -1, plan: CapturePlan = ZERO_PCM): void {
    if (this.current.state !== "off" || this.session) return;
    const devices = this.deps.media.devices;
    if (!devices) return;
    let probe = NO_PROBE;
    try {
      probe = this.deps.probe?.() ?? NO_PROBE;
    } catch {
      probe = NO_PROBE;
    }
    const s = new Session(target, sink, null, guardProbe(probe), plan);
    this.session = s;
    this.latestSession = s;
    this.set({ ...OFF, state: "asking", msg: 1, ends: 0, replyAfter, capture: plan });
    s.probe.begin(target);
    s.unwatch = this.deps.watch((reason) => this.dispose(reason));
    this.startMic(s, true);
  }

  mute(): void {
    const s = this.session;
    if (!s || s.ended || s.muted) return;
    s.muted = true;
    this.stopMic(s);
    const audio = s.audio;
    s.audio = null;
    void Promise.resolve(audio?.close()).catch(() => {});
    this.muteGateway(s);
    this.patch({ state: "muted" });
  }

  unmute(): void {
    const s = this.session;
    if (!s || s.ended || !s.muted) return;
    if (s.released) {
      s.muted = false;
      this.patch({ state: "speaking" });
      return;
    }
    if (s.asking) return;
    s.muted = false;
    this.startMic(s, false);
  }

  private openReader(s: Session): void {
    const playback = this.deps.openPlayback();
    if (!playback) return;
    s.reader = new Reader({ playback, openSay: () => this.deps.openSay(s.target), setTimeout: (fn, ms) => this.deps.setTimeout(fn, ms), clearTimeout: (id) => this.deps.clearTimeout(id), now: () => this.deps.now() }, {
      speaking: (turn) => this.speaking(s, turn),
      draining: () => this.reacquire(s),
      resumed: () => this.release(s),
      quiet: (clipped) => this.quiet(s, clipped),
    });
  }

  resumeAudio(): void {
    const s = this.session;
    if (!s || s.ended) return;
    const audio = s.audio;
    void Promise.all([Promise.resolve(audio?.resume?.()).catch(() => {}), s.reader?.resume()]).then(() => this.checkSuspended(s));
  }

  private suspended(s: Session): boolean {
    return s.audio?.state === "suspended" || !!s.reader?.suspended;
  }

  private checkSuspended(s: Session): void {
    if (s.ended || s !== this.session) return;
    const needsTap = this.suspended(s);
    if (needsTap !== this.current.needsTap) this.patch({ needsTap });
  }

  private watchSuspended(s: Session): void {
    if (!this.suspended(s)) return;
    this.deps.setTimeout(() => this.checkSuspended(s), RESUME_WAIT_MS);
  }

  private claim(s: Session, type: SessionType): void {
    s.claimed = true;
    this.deps.audioSession(type);
  }

  private openCapture(s: Session): void {
    const audio = this.deps.openAudio();
    s.audio = audio;
    audio?.addEventListener?.("statechange", () => {
      const st = audio.state;
      if (s.ended || !st || s.audio !== audio) return;
      s.probe.audioState(st);
      if (st === "running" && this.current.needsTap) this.checkSuspended(s);
      if (s.capturing && st !== "running" && st !== "closed") this.interrupted(s);
    });
  }

  private stopMic(s: Session): void {
    s.gen++;
    s.capturing = false;
    this.deps.clearTimeout(s.stall);
    s.capture?.stop();
    s.capture = null;
    s.stream?.getTracks().forEach((t) => t.stop());
    s.stream = null;
  }

  private muteGateway(s: Session): void {
    if (s.gatewayMuted) return;
    s.gatewayMuted = true;
    this.sendMute(s);
  }

  private sendMute(s: Session): void {
    const sock = s.socket;
    if (!s.gatewayMuted || s.muteSent || !s.ready || !sock || sock.readyState !== 1) return;
    s.muteSent = true;
    sock.send(JSON.stringify({ type: "mute" }));
  }

  private release(s: Session): void {
    if (s.ended || s.plan.capture !== "release" || s.released) return;
    s.released = true;
    this.stopMic(s);
    if (s.plan.gap === "mute") this.muteGateway(s);
    void Promise.resolve(s.audio?.suspend?.()).catch(() => {});
    this.claim(s, "playback");
  }

  private reacquire(s: Session): void {
    if (s.ended || !s.released) return;
    s.released = false;
    this.claim(s, "auto");
    if (s.muted) return;
    this.startMic(s, false);
  }

  private startMic(s: Session, first: boolean): void {
    const devices = this.deps.media.devices;
    if (!devices) return;
    const gen = s.gen;
    s.asking = true;
    devices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }).then((stream) => {
      s.asking = false;
      if (s.ended || s.gen !== gen || s.muted) {
        stream.getTracks().forEach((t) => t.stop());
        if (first && !s.ended && s.muted) this.connect(s);
        return;
      }
      this.claim(s, "play-and-record");
      if (!s.audio) this.openCapture(s);
      if (!s.reader) this.openReader(s);
      this.watchSuspended(s);
      const audio = s.audio;
      const stale = () => s.ended || s.audio !== audio || s.gen !== gen;
      s.stream = stream;
      s.probe.micGranted();
      for (const t of stream.getTracks()) {
        const cut = () => {
          if (s.stream === stream) this.interrupted(s);
        };
        t.addEventListener?.("ended", cut);
        t.addEventListener?.("mute", cut);
      }
      if (first) this.connect(s);
      return this.deps.capture(stream, (pcm, level) => this.frame(s, pcm, level), audio).then((cap) => {
        if (stale()) {
          cap.stop();
          return;
        }
        s.capture = cap;
        s.capturing = true;
        s.lastFrame = this.deps.now();
        s.probe.captureStarted(cap.info ?? UNKNOWN_CAPTURE);
        this.watchStall(s);
        if (first) this.listening(s);
        else {
          s.muted = false;
          if (s.gatewayMuted) {
            s.gatewayMuted = false;
            const sock = s.socket;
            if (s.muteSent && sock && sock.readyState === 1) sock.send(JSON.stringify({ type: "unmute" }));
            s.muteSent = false;
          }
          this.patch({ state: s.reader?.reading ? "speaking" : "listening" });
        }
      });
    }, (err: unknown) => {
      s.asking = false;
      if (s !== this.session || s.ended) return;
      s.probe.micDenied(err);
      this.dispose("mic", micFault(err));
    }).catch((err: unknown) => {
      if (s !== this.session || s.ended) return;
      s.code = "capture";
      s.probe.failed("capture", this.current.msg);
      this.dispose("mic", micFault(err));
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
    s.probe.cleared(this.current.msg);
    this.patch({ msg: this.current.msg + 1, preview: "" });
  }

  speak(turn: number): void {
    const s = this.session;
    if (!s || s.ended || !this.current.awaiting || turn <= this.current.replyAfter) return;
    this.patch({ awaiting: "", replyAfter: turn });
    if (s.canSpeak && s.reader) s.reader.speak(turn);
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
    this.stopMic(s);
    void Promise.resolve(s.audio?.close()).catch(() => {});
    const sock = s.socket;
    s.socket = null;
    s.queue = [];
    if (s.claimed) this.deps.audioSession("auto");
    const msg = this.current.msg;
    const text = (kept ?? this.current.preview).trim();
    this.set({ ...OFF, note, end: reason, ends: this.current.ends + 1 });
    const stop = stopReasonOf(reason, s.code);
    if (sock && sock.readyState === 1 && LEAVING.has(reason)) this.drain(s, sock, msg, text, stop);
    else {
      if (sock) {
        sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null;
        if (reason !== "drop") s.probe.socketClose({ code: 1000, reason: "client", wasClean: true });
        sock.close(1000);
      }
      if (text) s.sink.keep(text);
      s.probe.end(stop);
    }
  }

  private drain(s: Session, sock: SocketLike, msg: number, preview: string, stop: StopReason): void {
    let left = preview;
    let done = false;
    const finish = (text: string, note = "", close?: { code?: number; reason?: string; wasClean?: boolean }) => {
      if (done) return;
      done = true;
      this.deps.clearTimeout(timer);
      sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null;
      s.probe.socketClose(close ? { code: close.code ?? 1006, reason: close.reason ?? "", wasClean: close.wasClean ?? false } : { code: 1000, reason: "client", wasClean: true });
      sock.close(1000);
      if (text.trim()) s.sink.keep(text.trim());
      s.probe.end(stop);
      if (note && this.latestSession === s && !this.session && this.current.state === "off") this.patch({ note });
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
        s.probe.sent(n);
        s.sink.sent(n, text.trim());
        if (n >= msg) left = "";
      } else if (f.type === "unsent") {
        s.unsent = unsentNote(f.reason);
        if (s.unsent) s.probe.unsent(n, typeof f.words === "number" ? f.words : 0, f.reason as UnsentReason);
      } else if (f.type === "done") {
        s.probe.done(n);
        finish(text, f.maybe_sent === true && text.trim() ? MAYBE_SENT : text.trim() ? s.unsent : "");
      } else if (f.type === "error") {
        s.probe.failed(typeof f.code === "string" ? f.code : "", n);
        const kept = typeof f.kept === "string" ? f.kept : left;
        finish(kept, f.maybe_sent === true ? handsFreeFault("send-unknown", "") : kept.trim() && s.unsent ? s.unsent : handsFreeFault(typeof f.code === "string" ? f.code : "", text));
      }
    };
    sock.onclose = (ev) => finish(left, unknown(), ev ?? {});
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
    for (const frame of s.queue.splice(0)) {
      sock.send(frame);
      s.probe.frameSent(frame.byteLength);
    }
  }

  private interrupted(s: Session): void {
    if (s !== this.session || s.ended) return;
    s.probe.failed("interrupted", this.current.msg);
    this.dispose("interrupted", handsFreeFault("interrupted", ""));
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
    this.release(s);
    if (!s.muted) this.patch({ state: "speaking" });
  }

  private quiet(s: Session, clipped: number): void {
    if (s.ended) return;
    s.silent = false;
    const sock = s.socket;
    if (sock && sock.readyState === 1) sock.send(JSON.stringify({ type: "quiet", clipped_ms: clipped }));
    this.patch({ state: s.muted ? "muted" : s.capturing ? "listening" : this.current.state, note: clipped > 0 ? "You started before the tick; the first words were not heard." : this.current.note, tailMs: s.reader?.tailMs ?? 0 });
  }

  private frame(s: Session, pcm: ArrayBuffer, level = 0): void {
    if (s.ended || !s.capturing) return;
    s.lastFrame = this.deps.now();
    s.probe.captured();
    s.reader?.level(level);
    if (s.silent) pcm = new ArrayBuffer(pcm.byteLength);
    const sock = s.socket;
    if (sock && sock.readyState === 1) {
      sock.send(pcm);
      s.probe.frameSent(pcm.byteLength);
    } else {
      s.queue.push(pcm);
      if (s.queue.length > QUEUE_FRAMES) s.queue.shift();
    }
  }

  private connect(s: Session): void {
    const socket = this.deps.open(s.target, replyStreamOf(s.plan));
    socket.binaryType = "arraybuffer";
    s.socket = socket;
    socket.onopen = () => {
      if (s.ended) return;
      s.probe.socketOpen();
      this.flush(s);
    };
    socket.onmessage = (ev) => {
      if (!s.ended) this.receive(s, ev.data);
    };
    socket.onclose = (ev) => {
      if (s.ended) return;
      const reason = ev?.reason ?? "";
      s.probe.socketClose({ code: ev?.code ?? 1006, reason, wasClean: ev?.wasClean ?? false });
      if (reason === "disabled") this.deps.refused?.(reason);
      const lost = this.current.preview.trim() ? "Hands-free lost its connection. Your last words may or may not have been sent; check the transcript before sending them again." : "Hands-free lost its connection.";
      this.dispose("drop", /^[a-z][a-z0-9-]{0,31}$/.test(reason) && reason !== "client" ? handsFreeFault(reason, "") : lost);
    };
    socket.onerror = () => {};
    s.waiting = this.deps.setTimeout(() => {
      if (s.ended || s.ready) return;
      s.probe.failed("no-ready", this.current.msg);
      this.dispose("silent", handsFreeFault("silent", ""));
    }, READY_WAIT_MS);
  }

  private fallBack(s: Session, text: string): boolean {
    const asked = replyStreamOf(s.plan);
    if (s.ready || !asked || !text.includes("reply_stream") || s.sentUpTo > 0 || this.current.preview) return false;
    const sock = s.socket;
    if (sock) {
      sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null;
      sock.close(1000);
    }
    this.deps.clearTimeout(s.waiting);
    const refused = s.plan;
    s.plan = ZERO_PCM;
    this.deps.unavailable?.(refused);
    this.patch({ capture: ZERO_PCM });
    this.connect(s);
    return true;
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
        if (typeof f.threshold === "number" && f.threshold > 0 && f.threshold <= 1) s.threshold = f.threshold;
        s.probe.ready(rule.source === "form" ? "form" : "default");
        this.deps.clearTimeout(s.waiting);
        this.patch({ stop: stopRule(rule.text, rule.source) });
        this.sendMute(s);
        this.listening(s);
        return;
      }
      case "stop":
        this.patch({ stop: stopRule(f.text, f.source) });
        return;
      case "partial":
        if (msg < this.current.msg) return;
        s.probe.partial(msg);
        this.patch({ msg, preview: text, sending: false });
        return;
      case "check":
        if (msg >= this.current.msg && typeof f.p === "number" && typeof f.ms === "number") s.probe.check(msg, f.p, f.ms, s.threshold, typeof f.words === "number" ? f.words : undefined, f.late === true);
        return;
      case "unsent":
        s.unsent = unsentNote(f.reason);
        if (s.unsent) s.probe.unsent(msg, typeof f.words === "number" ? f.words : 0, f.reason as UnsentReason);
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
        s.probe.sent(msg);
        s.sink.sent(msg, text);
        if (s.canSpeak && s.reader && text) this.patch({ awaiting: text });
        if (msg >= this.current.msg) this.patch({ msg: msg + 1, preview: "", sending: false });
        return;
      case "done":
        s.probe.done(msg);
        this.dispose("server", f.maybe_sent === true && text ? MAYBE_SENT : text ? s.unsent : "", text);
        return;
      case "error": {
        const code = typeof f.code === "string" ? f.code : "";
        if (code === "bad-request" && this.fallBack(s, text)) return;
        s.code = code || "unknown";
        s.probe.failed(code, msg);
        if (code === "disabled") this.deps.refused?.(code);
        const kept = typeof f.kept === "string" ? f.kept : undefined;
        this.dispose("server", f.maybe_sent === true ? handsFreeFault("send-unknown", "") : kept && s.unsent ? s.unsent : handsFreeFault(code, text), kept);
        return;
      }
    }
  }
}
