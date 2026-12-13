export type AudioPhase = "idle" | "playing";

export interface SessionDeps {
  setType(type: "playback"): void;
}

export class AudioSession {
  private playing = new Set<string>();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: SessionDeps) {}

  phase(): AudioPhase {
    return this.playing.size ? "playing" : "idle";
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  apply(): void {
    this.deps.setType("playback");
  }

  clip(key: string, active: boolean): void {
    const had = this.playing.has(key);
    if (active === had) return;
    if (active) this.playing.add(key);
    else this.playing.delete(key);
    this.tell();
  }

  private tell(): void {
    for (const fn of [...this.listeners]) fn();
  }
}
