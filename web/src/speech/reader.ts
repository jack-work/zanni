import type { SocketLike } from "./live-words";
import { refusalText, type Refusal } from "./wire";

export interface LiveSound {
  start(): boolean;
  push(pcm: ArrayBuffer): void;
  end(): void;
  stop(): void;
  seconds(): number;
}

export interface StoredSound {
  play(audioId: string, atSeconds: number, speed: number): void;
  speed(speed: number): void;
  stop(): number;
}

export interface ReaderDeps {
  open(voice: string): SocketLike;
  live(drained: () => void): LiveSound;
  stored(on: { ended(): void; failed(): void }): StoredSound;
  sounding(on: boolean): void;
}

export interface ReaderSnapshot {
  readonly state: "idle" | "waiting" | "reading";
  readonly part: number;
  readonly parts: readonly string[];
  readonly speed: number;
  readonly voice: string;
  readonly note: string;
}

interface Made {
  socket: SocketLike | null;
  held: ArrayBuffer[];
  audioId: string;
  readonly tap: number;
}

type Source = "none" | "live" | "stored";

const UNPLAYED = "The stored sound could not be played. Play tries this part again.";
const LOST = "The connection was lost. Play goes on from this part.";

export class Reader {
  private current: ReaderSnapshot = {
    state: "idle", part: 0, parts: [], speed: 1, voice: "", note: "",
  };
  private made = new Map<number, Made>();
  private source: Source = "none";
  private resumeAt = 0;
  private tap = 0;
  private renewed = false;
  private sound: LiveSound | null = null;
  private readonly stored: StoredSound;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: ReaderDeps) {
    this.stored = deps.stored({
      ended: () => {
        if (this.source !== "stored") return;
        this.renewed = false;
        this.next();
      },
      failed: () => {
        if (this.source !== "stored") return;
        if (this.renewed) this.halt(UNPLAYED, true);
        else this.renew();
      },
    });
  }

  readonly snapshot = (): ReaderSnapshot => this.current;

  readonly subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  load(parts: readonly string[]): void {
    this.stop();
    this.forget();
    this.resumeAt = 0;
    this.set({ parts, part: 0, note: "" });
  }

  play(part = this.current.part): void {
    if (part < 0 || part >= this.current.parts.length) return;
    const at = part === this.current.part && this.current.state === "idle" ? this.resumeAt : 0;
    this.tap++;
    this.renewed = false;
    this.deps.sounding(true);
    this.begin(part, at);
  }

  stop(): void {
    if (this.current.state !== "idle") this.halt("");
  }

  setSpeed(speed: number): void {
    this.set({ speed });
    if (this.source === "stored") this.stored.speed(speed);
    else if (this.current.state !== "idle") this.sounded();
  }

  setVoice(voice: string): void {
    if (voice === this.current.voice) return;
    const going = this.current.state !== "idle";
    if (going) this.silence();
    this.forget();
    this.resumeAt = 0;
    this.set({ voice });
    if (going) this.play();
  }

  private set(next: Partial<ReaderSnapshot>): void {
    this.current = { ...this.current, ...next };
    for (const fn of [...this.listeners]) fn();
  }

  private begin(part: number, at: number): void {
    this.silence();
    this.resumeAt = 0;
    for (const n of [...this.made.keys()]) if (n !== part) this.drop(n);
    this.set({ part, state: "waiting", note: "" });
    this.ask(part);
    this.sounded(at);
  }

  private renew(): void {
    const { part } = this.current;
    this.renewed = true;
    this.silence();
    for (const [n, made] of [...this.made]) {
      if (n === part || made.tap !== this.tap) this.made.delete(n);
    }
    this.set({ state: "waiting", note: "" });
    this.ask(part);
  }

  private sounded(at = 0): void {
    const made = this.made.get(this.current.part);
    if (!made) return;
    const overtaken = this.source === "live" && this.current.speed !== 1;
    if (made.audioId && (this.source === "none" || overtaken)) {
      const from = this.source === "live" ? this.sound!.seconds() : at;
      this.silence();
      made.held = [];
      this.source = "stored";
      this.stored.play(made.audioId, from, this.current.speed);
      this.heard();
      return;
    }
    if (this.source !== "none" || this.current.speed !== 1 || !made.held.length) return;
    this.source = "live";
    const sound: LiveSound = this.deps.live(() => {
      if (this.sound === sound) this.next();
    });
    this.sound = sound;
    if (!sound.start()) {
      this.halt("The sound is locked. Tap Play once more.");
      return;
    }
    for (const pcm of made.held.splice(0)) sound.push(pcm);
    this.heard();
  }

  private heard(): void {
    this.set({ state: "reading" });
    this.askNext();
  }

  private askNext(): void {
    const { part, parts, state } = this.current;
    const stored = this.made.get(part)?.audioId;
    if (state === "reading" && stored && part + 1 < parts.length) this.ask(part + 1);
  }

  private next(): void {
    const { part, parts } = this.current;
    if (part + 1 < parts.length) this.begin(part + 1, 0);
    else {
      this.halt("Read to the end.");
      this.resumeAt = 0;
      this.set({ part: 0 });
    }
  }

  private halt(note: string, again = false): void {
    const { part } = this.current;
    if (this.source === "stored") this.resumeAt = this.stored.stop();
    else {
      const kept = this.source === "live" && this.made.get(part)?.audioId;
      this.resumeAt = kept ? this.sound!.seconds() : 0;
    }
    this.silence();
    if (again) this.made.delete(part);
    for (const n of [...this.made.keys()]) this.drop(n);
    this.set({ state: "idle", note });
    this.deps.sounding(false);
  }

  private silence(): void {
    const { source, sound } = this;
    this.source = "none";
    this.sound = null;
    if (source === "live") sound?.stop();
    if (source === "stored") this.stored.stop();
  }

  private drop(part: number): void {
    const made = this.made.get(part);
    if (!made || made.audioId) return;
    this.hangUp(made);
    this.made.delete(part);
  }

  private forget(): void {
    for (const made of this.made.values()) this.hangUp(made);
    this.made.clear();
  }

  private hangUp(made: Made): void {
    const socket = made.socket;
    made.socket = null;
    made.held = [];
    if (!socket) return;
    socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
    socket.close(1000);
  }

  private ask(part: number): void {
    if (this.made.has(part)) return;
    const text = this.current.parts[part]!.trim();
    const socket = this.deps.open(this.current.voice);
    const made: Made = { socket, held: [], audioId: "", tap: this.tap };
    this.made.set(part, made);
    socket.binaryType = "arraybuffer";
    socket.onopen = () => {
      socket.send(JSON.stringify({ text }));
      socket.send(JSON.stringify({ end: true }));
    };
    socket.onmessage = (ev) => this.receive(part, made, ev.data);
    socket.onclose = () => this.broke(part, made, LOST);
    socket.onerror = () => {};
  }

  private receive(part: number, made: Made, data: unknown): void {
    const here = part === this.current.part && this.current.state !== "idle";
    if (data instanceof ArrayBuffer) {
      if (here && this.source === "live") this.sound!.push(data);
      else made.held.push(data);
      if (here) this.sounded();
      return;
    }
    if (typeof data !== "string") return;
    let frame: Refusal & { audio_id?: string };
    try {
      frame = JSON.parse(data) as Refusal & { audio_id?: string };
    } catch {
      return;
    }
    if (frame.error) this.broke(part, made, refusalText("speak", frame));
    else if (frame.audio_id) {
      this.hangUp(made);
      made.audioId = frame.audio_id;
      if (!here) return;
      if (this.source === "live") this.sound!.end();
      this.sounded();
      this.askNext();
    }
  }

  private broke(part: number, made: Made, note: string): void {
    this.hangUp(made);
    this.made.delete(part);
    if (part === this.current.part && this.current.state !== "idle") this.halt(note);
  }
}
