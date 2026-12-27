import type { StoredSound } from "./reader";

const SILENCE_SAMPLES = 800;

function silence(): Blob {
  const rate = 8000;
  const wav = new DataView(new ArrayBuffer(44 + SILENCE_SAMPLES * 2));
  const word = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) wav.setUint8(at + i, text.charCodeAt(i));
  };
  word(0, "RIFF");
  wav.setUint32(4, 36 + SILENCE_SAMPLES * 2, true);
  word(8, "WAVEfmt ");
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, rate, true);
  wav.setUint32(28, rate * 2, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  word(36, "data");
  wav.setUint32(40, SILENCE_SAMPLES * 2, true);
  return new Blob([wav], { type: "audio/wav" });
}

export class ElementSound implements StoredSound {
  private readonly el = document.createElement("audio");
  private quiet = "";
  private playing = false;

  constructor(
    private readonly address: (audioId: string) => string,
    private readonly on: { ended(): void; failed(): void },
  ) {
    const el = this.el as HTMLAudioElement & { webkitPreservesPitch?: boolean };
    el.preservesPitch = true;
    el.webkitPreservesPitch = true;
    el.addEventListener("ended", () => {
      if (!this.playing) return;
      this.playing = false;
      this.on.ended();
    });
    el.addEventListener("error", () => this.fail());
  }

  unlock(): void {
    if (this.quiet) return;
    this.quiet = URL.createObjectURL(silence());
    this.el.src = this.quiet;
    void this.el.play().catch(() => {});
  }

  play(audioId: string, atSeconds: number, speed: number): void {
    const { el } = this;
    this.playing = true;
    el.src = this.address(audioId);
    el.defaultPlaybackRate = speed;
    el.playbackRate = speed;
    el.onloadedmetadata = () => {
      if (atSeconds > 0) el.currentTime = Math.min(atSeconds, el.duration || atSeconds);
    };
    el.play().catch((err: unknown) => {
      if (!(err instanceof DOMException && err.name === "AbortError")) this.fail();
    });
  }

  speed(speed: number): void {
    this.el.defaultPlaybackRate = speed;
    this.el.playbackRate = speed;
  }

  stop(): number {
    if (!this.playing) return 0;
    this.playing = false;
    this.el.pause();
    return this.el.currentTime;
  }

  private fail(): void {
    if (!this.playing) return;
    this.playing = false;
    this.on.failed();
  }
}
