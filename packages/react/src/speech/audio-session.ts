export type AudioPhase = "idle" | "playing";

export type PlatformType = "playback" | "play-and-record" | "auto";

export interface SessionDeps {
  setType(type: PlatformType): void;
}

export function setPlatformSession(type: PlatformType): void {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (!session) return;
  try {
    session.type = type;
  } catch {
    return;
  }
}

export class AudioSession {
  private playing = new Set<string>();
  private recording = false;
  private written: PlatformType | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: SessionDeps) {}

  phase(): AudioPhase {
    return this.playing.size ? "playing" : "idle";
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  clip(key: string, active: boolean): void {
    const had = this.playing.has(key);
    if (active === had) return;
    if (active) this.playing.add(key);
    else this.playing.delete(key);
    this.settle();
    this.tell();
  }

  record(on: boolean): void {
    this.recording = on;
    this.settle();
  }

  release(): void {
    const had = this.playing.size > 0;
    this.playing.clear();
    this.settle();
    if (had) this.tell();
  }

  private settle(): void {
    const want: PlatformType | null = this.recording ? "play-and-record" : this.playing.size ? "playback" : this.written && "auto";
    if (!want || want === this.written) return;
    this.written = want;
    this.deps.setType(want);
  }

  private tell(): void {
    for (const fn of [...this.listeners]) fn();
  }
}
