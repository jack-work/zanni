import { canRecord, micFault, type Capture, type Media } from "zanni-react/speech";
import { refusalText, type Refusal } from "./wire";

export const FRAME_BYTES = 6400;
export const FRAME_MS = 200;
export const FILE_PACE = 2;
export const QUEUE_BYTES = 10 * 32000;
export const WARN_MS = 30000;
export const SPARE_MS = 5000;
export const FINISH_WAIT_MS = 25000;
export const FINISH_SLOW_MS = 5000;
export const QUIET_MS = 3 * 60000;
export const READY_WAIT_MS = 15000;
const BYTES_PER_MS = 32;
const REFUSED_AT_START = "The recognizer refused to start, so nothing was written down. "
  + "Your microphone is fine. Try again.";
const NEARLY_OVER = "This recording ends in half a minute. "
  + "The words are kept, and you can record on.";

export interface SocketLike {
  binaryType: string;
  readonly readyState: number;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send(data: string | ArrayBuffer): void;
  close(code?: number): void;
}

export type ListenState =
  | "unsupported" | "idle" | "asking" | "recording" | "opening" | "playing" | "finishing";

export interface ListenSnapshot {
  readonly state: ListenState;
  readonly firm: string;
  readonly pale: string;
  readonly heardMs: number;
  readonly totalMs: number;
  readonly note: string;
  readonly quiet: boolean;
  readonly failed?: boolean;
}

export type Opened = { readonly frames: readonly ArrayBuffer[] } | { readonly text: string };

export interface LiveWordsDeps {
  readonly media: Media;
  now(): number;
  sessionMs(): number;
  open(): SocketLike;
  openAudio(): AudioContext | null;
  capture(
    stream: MediaStream,
    onFrame: (pcm: ArrayBuffer, level: number) => void,
    audio: AudioContext,
  ): Promise<Capture>;
  recording(on: boolean): void;
  awake(on: boolean): void;
  watch(leave: (why: "hidden" | "gone") => void): () => void;
  level(value: number): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

interface ServerFrame extends Refusal {
  readonly type?: string;
  readonly text?: string;
  readonly code?: string;
}

export function streamFault(code: string): string {
  switch (code) {
    case "idle":
      return "No sound arrived.";
    case "too-long":
      return "Stopped at the length limit.";
    default:
      return "Speech is not available right now.";
  }
}

const kept = (why: string, words: string) => (words ? `${why} The words are kept.` : why);

export class LiveWords {
  private current: ListenSnapshot;
  private token = 0;
  private stream: MediaStream | null = null;
  private audio: AudioContext | null = null;
  private graph: Capture | null = null;
  private unwatch: (() => void) | null = null;
  private socket: SocketLike | null = null;
  private loading: AbortController | null = null;
  private ready = false;
  private ending = false;
  private queue: ArrayBuffer[] = [];
  private queued = 0;
  private heard = 0;
  private before = "";
  private finals: string[] = [];
  private partial = "";
  private why = "";
  private waiting: unknown;
  private pumping: unknown;
  private slow: unknown;
  private silence: unknown;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: LiveWordsDeps) {
    this.current = {
      state: this.resting(), firm: "", pale: "", heardMs: 0, totalMs: 0, note: "", quiet: false,
    };
  }

  readonly snapshot = (): ListenSnapshot => this.current;

  readonly subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  record(): void {
    const devices = this.deps.media.devices;
    if (this.current.state !== "idle" || !devices) return;
    const token = this.begin("asking");
    this.unwatch = this.deps.watch((why) => {
      if (token !== this.token) return;
      if (why === "gone") this.cancel();
      else this.stop(kept("Stopped, because the page was hidden.", this.words()));
    });
    this.deps.recording(true);
    this.deps.awake(true);
    this.audio = this.deps.openAudio();
    const audio = this.audio;
    const wanted = { channelCount: 1, echoCancellation: true, noiseSuppression: true };
    devices.getUserMedia({ audio: wanted }).then(async (stream) => {
      if (token !== this.token || !audio) {
        stream.getTracks().forEach((t) => t.stop());
        if (token === this.token) this.fail("This browser cannot record.");
        return;
      }
      this.stream = stream;
      stream.getTracks().forEach((t) => t.addEventListener("ended", () => {
        if (token === this.token) this.stop(kept("The microphone was taken away.", this.words()));
      }));
      this.connect(token);
      const hear = (pcm: ArrayBuffer, level: number) => this.hear(token, pcm, level);
      const graph = await this.deps.capture(stream, hear, audio);
      if (token !== this.token || this.ending) {
        graph.stop();
        return;
      }
      this.graph = graph;
      this.set({ state: "recording" });
      this.newWord();
    }).catch((err: unknown) => {
      if (token === this.token) this.fail(micFault(err));
    });
  }

  openFile(load: (signal: AbortSignal) => Promise<Opened>): void {
    if (this.current.state !== "idle" && this.current.state !== "unsupported") return;
    const token = this.begin("opening");
    const loading = new AbortController();
    this.loading = loading;
    load(loading.signal).then((opened) => {
      if (token !== this.token) return;
      this.loading = null;
      if ("text" in opened) this.finish(opened.text);
      else {
        this.connect(token);
        const bytes = opened.frames.reduce((n, f) => n + f.byteLength, 0);
        this.set({ state: "playing", totalMs: bytes / BYTES_PER_MS });
        this.pump(token, opened.frames);
      }
    }).catch((err: unknown) => {
      if (token !== this.token) return;
      this.fail((err instanceof Error && err.message) || "This file could not be read.");
    });
  }

  stop(why = ""): void {
    const { state } = this.current;
    if (state === "asking" || state === "opening") {
      this.cancel(why);
      return;
    }
    if (state !== "recording" && state !== "playing") return;
    this.why = why;
    this.ending = true;
    this.closeMicrophone();
    this.deps.clearTimeout(this.pumping);
    this.set({ state: "finishing", note: "Finishing." });
    if (this.ready) this.say("end");
    const token = this.token;
    this.slow = this.deps.setTimeout(() => {
      if (token === this.token) this.set({ note: "Still waiting for the last words." });
    }, FINISH_SLOW_MS);
    this.wait();
  }

  cancel(note = ""): void {
    this.say("cancel");
    this.settle(note);
  }

  clear(): void {
    if (this.current.state !== "idle" && this.current.state !== "unsupported") return;
    this.before = "";
    this.set({ firm: "", pale: "", heardMs: 0, totalMs: 0, note: "", quiet: false });
  }

  private begin(state: ListenState): number {
    this.before = this.current.firm;
    this.finals = [];
    this.partial = "";
    this.queue = [];
    this.queued = 0;
    this.heard = 0;
    this.why = "";
    this.ready = false;
    this.ending = false;
    this.set({ state, pale: "", heardMs: 0, totalMs: 0, note: "", quiet: false, failed: false });
    return ++this.token;
  }

  private set(next: Partial<ListenSnapshot>): void {
    this.current = { ...this.current, ...next };
    for (const fn of [...this.listeners]) fn();
  }

  private resting(): ListenState {
    return canRecord(this.deps.media) ? "idle" : "unsupported";
  }

  private words(): string {
    return [...this.finals, this.partial].filter(Boolean).join(" ");
  }

  private firm(words: string): string {
    return [this.before, words].filter(Boolean).join("\n\n");
  }

  private say(type: "end" | "cancel"): void {
    if (this.socket?.readyState === 1) this.socket.send(JSON.stringify({ type }));
  }

  private newWord(): void {
    this.deps.clearTimeout(this.silence);
    if (this.current.state !== "recording") return;
    const token = this.token;
    this.silence = this.deps.setTimeout(() => {
      if (token !== this.token || this.current.state !== "recording") return;
      this.set({ quiet: true });
      this.stop(kept("Stopped after 3 minutes without a new word.", this.words()));
    }, QUIET_MS);
  }

  private wait(): void {
    const token = this.token;
    this.deps.clearTimeout(this.waiting);
    this.waiting = this.deps.setTimeout(() => {
      if (token === this.token) this.fail(kept("The last words did not arrive.", this.words()));
    }, FINISH_WAIT_MS);
  }

  private closeMicrophone(): void {
    this.deps.clearTimeout(this.silence);
    if (!this.unwatch) return;
    this.unwatch();
    this.unwatch = null;
    this.graph?.stop();
    this.graph = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.audio?.close().catch(() => {});
    this.audio = null;
    this.deps.level(0);
    this.deps.awake(false);
    this.deps.recording(false);
  }

  private settle(note: string): void {
    this.token++;
    this.closeMicrophone();
    this.loading?.abort();
    this.loading = null;
    this.deps.clearTimeout(this.waiting);
    this.deps.clearTimeout(this.pumping);
    this.deps.clearTimeout(this.slow);
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      socket.close(1000);
    }
    this.queue = [];
    const words = this.words();
    this.finals = [];
    this.partial = "";
    const firm = words ? this.firm(words) : this.current.firm;
    this.set({ state: this.resting(), firm, pale: "", note });
  }

  private fail(note: string): void {
    this.settle(note);
    this.set({ failed: true });
  }

  private finish(text: string): void {
    const words = text.trim() || this.words();
    this.finals = [words];
    this.partial = "";
    this.settle(words ? this.why : this.why || "No words were heard.");
  }

  private connect(token: number): void {
    const socket = this.deps.open();
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    socket.onmessage = (ev) => {
      if (token === this.token) this.receive(ev.data);
    };
    socket.onclose = () => {
      if (token === this.token) this.fail(kept("The connection was lost.", this.words()));
    };
    socket.onerror = () => {};
    this.waiting = this.deps.setTimeout(() => {
      if (token === this.token && !this.ready) this.fail(streamFault("unreachable"));
    }, READY_WAIT_MS);
  }

  private hear(token: number, pcm: ArrayBuffer, level: number): void {
    if (token !== this.token || this.ending) return;
    this.deps.level(level);
    this.send(pcm);
    const left = this.deps.sessionMs() - this.heard / BYTES_PER_MS;
    if (left <= SPARE_MS) this.stop(kept("Stopped at the length limit.", this.words()));
    else if (left <= WARN_MS && !this.current.note) this.set({ note: NEARLY_OVER });
  }

  private send(pcm: ArrayBuffer): void {
    const second = Math.floor(this.heard / BYTES_PER_MS / 1000);
    this.heard += pcm.byteLength;
    if (this.ready && this.socket?.readyState === 1) this.socket.send(pcm);
    else {
      this.queue.push(pcm);
      this.queued += pcm.byteLength;
      while (this.queued > QUEUE_BYTES) this.queued -= this.queue.shift()!.byteLength;
    }
    const heardMs = this.heard / BYTES_PER_MS;
    if (Math.floor(heardMs / 1000) !== second) this.set({ heardMs });
  }

  private pump(token: number, frames: readonly ArrayBuffer[]): void {
    let began = -1;
    let next = 0;
    const step = () => {
      if (token !== this.token || this.ending) return;
      if (this.ready) {
        if (began < 0) began = this.deps.now();
        const due = Math.floor((this.deps.now() - began) * FILE_PACE / FRAME_MS) + 1;
        while (next < Math.min(due, frames.length)) this.send(frames[next++]!);
      }
      if (next >= frames.length) this.stop();
      else this.pumping = this.deps.setTimeout(step, FRAME_MS / FILE_PACE);
    };
    step();
  }

  private receive(raw: unknown): void {
    if (typeof raw !== "string") return;
    let frame: ServerFrame;
    try {
      frame = JSON.parse(raw) as ServerFrame;
    } catch {
      return;
    }
    if (this.ending) this.wait();
    if (frame.type === "ready") {
      this.ready = true;
      if (!this.ending) this.deps.clearTimeout(this.waiting);
      for (const pcm of this.queue.splice(0)) this.socket?.send(pcm);
      this.queued = 0;
      if (this.ending) this.say("end");
    } else if (frame.type === "partial") {
      const words = (frame.text ?? "").trim();
      if (words && words !== this.partial) this.newWord();
      this.partial = words;
      this.set({ pale: this.partial });
    } else if (frame.type === "final") {
      if (frame.text?.trim()) {
        this.finals.push(frame.text.trim());
        this.newWord();
      }
      this.partial = "";
      this.set({ firm: this.firm(this.words()), pale: "" });
    } else if (frame.type === "done") this.finish(frame.text ?? "");
    else if (frame.type === "error" || frame.error) {
      const { code } = frame;
      const refused = !code || code === "day-limit" || code === "busy";
      const why = refused
        ? refusalText("listen", { ...frame, error: code || frame.error })
        : code === "speech" && !this.ready ? REFUSED_AT_START : streamFault(code);
      this.fail(kept(why, this.words()));
    }
  }
}
