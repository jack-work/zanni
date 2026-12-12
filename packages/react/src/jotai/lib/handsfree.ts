import { canRecord, micFault, type Media } from "./mic";
import { NO_PROBE, type CaptureInfo, type HandsFreeProbe, type StopReason } from "../telemetry/handsfree";

export const QUEUE_FRAMES = 50;
export const CLOSE_WAIT_MS = 4000;
export const READY_WAIT_MS = 10000;

export type HandsFreeState = "unsupported" | "off" | "asking" | "listening" | "closing";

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
  watch?(fn: (state: string) => void): void;
}

export interface HandsFreeDeps {
  readonly media: Media;
  open(target: string): SocketLike;
  capture(stream: MediaStream, onFrame: (pcm: ArrayBuffer, level: number) => void): Promise<Capture>;
  recording(on: boolean): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  readonly probe?: HandsFreeProbe;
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
    case "send":
      return "The figaro did not take the message; it is in the box.";
    case "decide":
      return "Hands-free could not tell when you finished; it stopped.";
    case "speech":
    case "unreachable":
      return "Hands-free is not available right now.";
    default:
      return "Hands-free failed: " + (text || code);
  }
}

type ServerFrame = { type?: unknown; msg?: unknown; text?: unknown; code?: unknown; kept?: unknown; stop?: unknown; source?: unknown; threshold?: unknown; p?: unknown; ms?: unknown };

const UNKNOWN_CAPTURE: CaptureInfo = { kind: "worklet", mime: "pcm-s16le", sampleRate: 0, contextState: "unknown", recorderState: "none" };

const OFF: HandsFreeSnapshot = { state: "off", msg: 0, preview: "", note: "", stop: null };

function stopRule(text: unknown, source: unknown): StopRule | null {
  if (typeof text !== "string" || !text.trim()) return null;
  return { text: text.trim(), source: source === "form" ? "form" : "default" };
}

export class HandsFree {
  private current: HandsFreeSnapshot;
  private token = 0;
  private stream: MediaStream | null = null;
  private capture: Capture | null = null;
  private socket: SocketLike | null = null;
  private queue: ArrayBuffer[] = [];
  private closing: unknown;
  private waiting: unknown;
  private ready = false;
  private capturing = false;
  private sentUpTo = 0;
  private sink: HandsFreeSink = { sent() {}, keep() {} };
  private threshold = 0.9;
  private readonly probe: HandsFreeProbe;
  private readonly listeners = new Set<(s: HandsFreeSnapshot) => void>();

  constructor(private readonly deps: HandsFreeDeps) {
    this.probe = deps.probe ?? NO_PROBE;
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
    if (this.current.state === "off") this.start(target, sink);
  }

  off(): void {
    const s = this.current.state;
    if (s === "listening" || (s === "asking" && this.capturing)) this.close();
    else if (s === "asking") this.quit("", "user");
  }

  clear(): void {
    if (this.current.state !== "listening") return;
    const s = this.socket;
    if (s && s.readyState === 1) s.send(JSON.stringify({ type: "clear" }));
    this.probe.cleared(this.current.msg);
    this.patch({ msg: this.current.msg + 1, preview: "" });
  }

  cancel(): void {
    if (this.current.state === "unsupported" || this.current.state === "off") return;
    const s = this.socket;
    if (s && s.readyState === 1) s.send(JSON.stringify({ type: "cancel" }));
    this.token++;
    this.teardown();
    this.probe.end("user");
    this.set(OFF);
  }

  private set(next: HandsFreeSnapshot): void {
    this.current = next;
    for (const fn of [...this.listeners]) fn(next);
  }

  private patch(p: Partial<HandsFreeSnapshot>): void {
    this.set({ ...this.current, ...p });
  }

  private stopAudio(): void {
    this.capturing = false;
    this.capture?.stop();
    this.capture = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  private teardown(): void {
    this.deps.clearTimeout(this.closing);
    this.deps.clearTimeout(this.waiting);
    this.ready = false;
    this.stopAudio();
    const s = this.socket;
    this.socket = null;
    if (s) {
      s.onopen = s.onmessage = s.onclose = s.onerror = null;
      this.probe.socketClose({ code: 1000, reason: "client", wasClean: true });
      s.close(1000);
    }
    this.queue = [];
    this.deps.recording(false);
  }

  private quit(note: string, reason: StopReason, kept?: string): void {
    const text = (kept ?? this.current.preview).trim();
    this.token++;
    this.teardown();
    this.probe.end(reason);
    if (text) this.sink.keep(text);
    this.set({ ...OFF, note });
  }

  private flush(): void {
    const s = this.socket;
    if (!s || s.readyState !== 1) return;
    for (const frame of this.queue.splice(0)) {
      s.send(frame);
      this.probe.frameSent(frame.byteLength);
    }
  }

  private frame(token: number, pcm: ArrayBuffer): void {
    if (token !== this.token || !this.capturing) return;
    this.probe.captured();
    const s = this.socket;
    if (s && s.readyState === 1) {
      s.send(pcm);
      this.probe.frameSent(pcm.byteLength);
    } else {
      this.queue.push(pcm);
      if (this.queue.length > QUEUE_FRAMES) this.queue.shift();
    }
  }

  private start(target: string, sink: HandsFreeSink): void {
    const token = ++this.token;
    const devices = this.deps.media.devices;
    if (!devices) return;
    this.sink = sink;
    this.queue = [];
    this.sentUpTo = 0;
    this.ready = false;
    this.capturing = false;
    this.set({ ...OFF, state: "asking", msg: 1 });
    this.probe.begin(target);
    this.deps.recording(true);
    devices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }).then(
      (stream) => {
        if (token !== this.token) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        this.stream = stream;
        this.probe.micGranted();
        this.connect(token, target);
        return this.deps.capture(stream, (pcm) => this.frame(token, pcm)).then(
          (cap) => {
            if (token !== this.token) {
              cap.stop();
              return;
            }
            this.capture = cap;
            this.capturing = true;
            this.probe.captureStarted(cap.info ?? UNKNOWN_CAPTURE);
            cap.watch?.((state) => {
              if (token === this.token) this.probe.audioState(state);
            });
            this.listening();
          },
          (err: unknown) => {
            if (token !== this.token) return;
            this.probe.failed("capture", this.current.msg);
            this.quit(micFault(err), "error");
          },
        );
      },
      (err: unknown) => {
        if (token !== this.token) return;
        this.probe.micDenied(err);
        this.quit(micFault(err), "error");
      },
    );
  }

  private connect(token: number, target: string): void {
    const socket = this.deps.open(target);
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    socket.onopen = () => {
      if (token !== this.token) return;
      this.probe.socketOpen();
      this.flush();
    };
    socket.onmessage = (ev) => {
      if (token === this.token) this.receive(ev.data);
    };
    socket.onclose = (ev) => {
      if (token !== this.token) return;
      const reason = ev?.reason ?? "";
      this.probe.socketClose({ code: ev?.code ?? 1006, reason, wasClean: ev?.wasClean ?? false });
      const closing = this.current.state === "closing";
      this.quit(
        closing ? "" : /^[a-z][a-z0-9-]{0,31}$/.test(reason) && reason !== "client" ? handsFreeFault(reason, "") : "Hands-free lost its connection.",
        closing ? "user" : "drop",
      );
    };
    socket.onerror = () => {};
    this.waiting = this.deps.setTimeout(() => {
      if (token !== this.token || this.ready) return;
      this.probe.failed("no-ready", this.current.msg);
      this.quit(handsFreeFault("silent", ""), "error");
    }, READY_WAIT_MS);
  }

  private listening(): void {
    if (this.ready && this.capturing && this.current.state === "asking") this.patch({ state: "listening" });
  }

  private close(): void {
    const token = this.token;
    this.stopAudio();
    this.flush();
    const s = this.socket;
    if (!s || s.readyState !== 1) {
      this.quit("", "user");
      return;
    }
    s.send(JSON.stringify({ type: "end" }));
    this.patch({ state: "closing" });
    this.closing = this.deps.setTimeout(() => {
      if (token === this.token) this.quit("", "timeout");
    }, CLOSE_WAIT_MS);
  }

  private receive(raw: unknown): void {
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
        this.ready = true;
        this.deps.clearTimeout(this.waiting);
        if (typeof f.threshold === "number" && f.threshold > 0 && f.threshold <= 1) this.threshold = f.threshold;
        this.probe.ready(rule.source === "form" ? "form" : "default");
        this.patch({ stop: stopRule(rule.text, rule.source) });
        this.listening();
        return;
      }
      case "stop":
        this.patch({ stop: stopRule(f.text, f.source) });
        return;
      case "partial":
        if (msg < this.current.msg) return;
        this.probe.partial(msg);
        this.patch({ msg, preview: text });
        return;
      case "check":
        if (msg >= this.current.msg && typeof f.p === "number" && typeof f.ms === "number") this.probe.check(msg, f.p, f.ms, this.threshold);
        return;
      case "sent":
        if (msg <= this.sentUpTo) return;
        this.sentUpTo = msg;
        this.probe.sent(msg);
        this.sink.sent(msg, text);
        if (msg >= this.current.msg) this.patch({ msg: msg + 1, preview: "" });
        return;
      case "done":
        this.probe.done(msg);
        this.quit("", "user", text);
        return;
      case "error": {
        const code = typeof f.code === "string" ? f.code : "";
        this.probe.failed(code, msg);
        this.quit(handsFreeFault(code, text), code === "idle" ? "silence" : "error", typeof f.kept === "string" ? f.kept : undefined);
        return;
      }
    }
  }
}
