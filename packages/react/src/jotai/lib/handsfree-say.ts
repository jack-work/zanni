import type { SocketLike } from "./handsfree";

export const TICK_MS = 120;
export const TAIL_MIN_MS = 150;
export const TAIL_MAX_MS = 800;
export const TAIL_DEFAULT_MS = 300;
export const CALIBRATE_MS = 1000;
export const DRAIN_GRACE_MS = 1500;

export interface Playback {
  readonly outputLatencyMs: number;
  now(): number;
  schedule(pcm: ArrayBuffer, rate: number, at: number): number;
  tick(at: number): () => void;
  stop(): void;
  close(): void;
  readonly state?: string;
  resume?(): Promise<void> | void;
}

export interface ReaderDeps {
  readonly playback: Playback;
  openSay(): SocketLike;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  now(): number;
}

export interface ReaderEvents {
  speaking(turn: number): void;
  draining(): void;
  resumed(): void;
  quiet(clippedMs: number): void;
}

type SayFrame = { type?: unknown; turn?: unknown; rate?: unknown; why?: unknown; code?: unknown };

export class Reader {
  private socket: SocketLike | null = null;
  private turn = -1;
  private rate = 24000;
  private playEnd = 0;
  private drainBy = 0;
  private sayDone = true;
  private speaking = false;
  private inTail = false;
  private cancelTick: () => void = () => {};
  private tailStart = 0;
  private tailLevel = 0;
  private clipped = 0;
  private floor = 0;
  private lastLevel = 0;
  private timers: unknown[] = [];
  private calibrating: { at: number; levels: [number, number][] } | null = null;
  private closed = false;
  tailMs = TAIL_DEFAULT_MS;
  measured = false;

  constructor(private readonly deps: ReaderDeps, private readonly on: ReaderEvents) {}

  speak(turn: number): void {
    if (this.closed) return;
    if (!this.socket) this.connect();
    this.turn = turn;
    this.sayDone = false;
    this.send({ type: "say", turn });
  }

  stopReading(): void {
    if (this.closed || (!this.speaking && this.sayDone)) return;
    if (!this.sayDone) this.send({ type: "cancel" });
    this.sayDone = true;
    this.deps.playback.stop();
    this.playEnd = this.deps.playback.now();
    if (this.speaking && !this.inTail) this.beginTail();
  }

  calibrate(): void {
    if (this.closed || this.calibrating || this.measured) return;
    const at = this.deps.playback.now();
    this.calibrating = { at, levels: [] };
    this.deps.playback.tick(at);
    this.later(() => this.finishCalibration(), CALIBRATE_MS);
  }

  level(level: number): void {
    const now = this.deps.playback.now();
    this.lastLevel = level;
    if (!this.inTail && !this.speaking) this.floor = this.floor ? this.floor * 0.95 + level * 0.05 : level;
    if (this.calibrating) this.calibrating.levels.push([now - this.calibrating.at, level]);
    if (this.inTail) {
      const t = now - this.tailStart;
      const envelope = this.floor + (this.tailLevel - this.floor) * Math.exp((-5 * t) / Math.max(1, this.tailMs));
      const inTick = t >= this.tailMs - TICK_MS;
      if (!inTick && level > Math.max(envelope * 1.5, this.floor * 2 + 0.02)) this.clipped += 40;
    }
  }

  get suspended(): boolean {
    return this.deps.playback.state === "suspended";
  }

  resume(): Promise<void> {
    return Promise.resolve(this.deps.playback.resume?.()).catch(() => {});
  }

  get reading(): boolean {
    return this.speaking;
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    for (const t of this.timers) this.deps.clearTimeout(t);
    this.timers = [];
    const s = this.socket;
    this.socket = null;
    if (s) {
      s.onopen = s.onmessage = s.onclose = s.onerror = null;
      if (s.readyState === 1 && !this.sayDone) s.send(JSON.stringify({ type: "cancel" }));
      s.close(1000);
    }
    this.deps.playback.stop();
    this.deps.playback.close();
  }

  private later(fn: () => void, ms: number): void {
    this.timers.push(this.deps.setTimeout(() => {
      if (!this.closed) fn();
    }, ms));
  }

  private send(frame: object): void {
    const s = this.socket;
    if (s && s.readyState === 1) s.send(JSON.stringify(frame));
    else this.pending.push(JSON.stringify(frame));
  }

  private pending: string[] = [];

  private connect(): void {
    const s = this.deps.openSay();
    s.binaryType = "arraybuffer";
    this.socket = s;
    s.onopen = () => {
      for (const f of this.pending.splice(0)) s.send(f);
    };
    s.onmessage = (ev) => this.receive(ev.data);
    s.onclose = () => {
      if (this.closed) return;
      this.socket = null;
      this.sayDone = true;
      this.checkDrain();
    };
    s.onerror = () => {};
  }

  private finishCalibration(): void {
    const c = this.calibrating;
    this.calibrating = null;
    if (!c || c.levels.length < 5) return;
    const before = c.levels.filter(([t]) => t < 0).map(([, l]) => l);
    const floor = before.length ? Math.min(...before) : Math.min(...c.levels.map(([, l]) => l));
    const after = c.levels.filter(([t]) => t >= TICK_MS);
    const settled = after.find(([, l]) => l <= floor * 1.5 + 0.01);
    if (!settled) return;
    const decay = settled[0] - TICK_MS;
    this.tailMs = Math.round(Math.min(TAIL_MAX_MS, Math.max(TAIL_MIN_MS, decay + TICK_MS + this.deps.playback.outputLatencyMs)));
    this.measured = true;
  }

  private receive(raw: unknown): void {
    if (this.closed) return;
    if (raw instanceof ArrayBuffer) {
      this.chunk(raw);
      return;
    }
    if (typeof raw !== "string") return;
    let f: SayFrame;
    try {
      f = JSON.parse(raw) as SayFrame;
    } catch {
      return;
    }
    if (typeof f.turn === "number" && f.turn !== this.turn) return;
    switch (f.type) {
      case "audio.start":
        if (typeof f.rate === "number" && f.rate > 0) this.rate = f.rate;
        return;
      case "audio.end":
      case "audio.cancel":
      case "error":
        this.sayDone = true;
        this.checkDrain();
        return;
    }
  }

  private chunk(pcm: ArrayBuffer): void {
    if (this.sayDone) return;
    const now = this.deps.playback.now();
    if (this.inTail) {
      this.abortTail();
      this.on.resumed();
    }
    if (!this.speaking) {
      this.speaking = true;
      this.on.speaking(this.turn);
    }
    this.playEnd = this.deps.playback.schedule(pcm, this.rate, Math.max(now, this.playEnd));
    this.drainBy = this.deps.now() + Math.max(0, this.playEnd - now) + DRAIN_GRACE_MS;
    this.later(() => this.checkDrain(), Math.max(0, this.playEnd - now) + 20);
  }

  private checkDrain(): void {
    if (!this.speaking || this.inTail) return;
    const now = this.deps.playback.now();
    if (now + 1 >= this.playEnd) {
      this.beginTail();
      return;
    }
    const wall = this.deps.now();
    if (wall >= this.drainBy) {
      this.deps.playback.stop();
      this.playEnd = now;
      this.beginTail();
      return;
    }
    this.later(() => this.checkDrain(), Math.min(this.playEnd - now, this.drainBy - wall) + 20);
  }

  private beginTail(): void {
    this.inTail = true;
    this.tailStart = this.deps.playback.now();
    this.tailLevel = Math.max(this.lastLevel, this.floor);
    this.clipped = 0;
    this.cancelTick = this.deps.playback.tick(this.tailStart + this.tailMs - TICK_MS);
    this.later(() => this.endTail(), this.tailMs);
    this.on.draining();
  }

  private abortTail(): void {
    this.inTail = false;
    this.cancelTick();
    this.cancelTick = () => {};
  }

  private endTail(): void {
    if (!this.inTail) return;
    this.inTail = false;
    this.speaking = false;
    this.on.quiet(this.clipped);
  }
}
