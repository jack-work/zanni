import { FRAME_BYTES, type Opened } from "./live-words";
import { FILE_BYTES, SESSION_MS, type Service, type Wire } from "./wire";
import { WORDS_RATE, readWav } from "./wav";

const DECODE_BYTES = 100 * 1024 * 1024;
const SENT_WHOLE: readonly [RegExp, string][] = [
  [/webm/, "audio/webm"],
  [/ogg|oga|opus/, "audio/ogg"],
  [/mp4|m4a/, "audio/mp4"],
];

export function wholeType(file: { readonly name: string; readonly type: string }): string | null {
  const kind = `${file.type} ${file.name.split(".").pop() ?? ""}`.toLowerCase();
  return SENT_WHOLE.find(([pattern]) => pattern.test(kind))?.[1] ?? null;
}

export function pcmFrames(channels: readonly Float32Array[]): ArrayBuffer[] {
  const length = channels[0]?.length ?? 0;
  const perFrame = FRAME_BYTES / 2;
  const frames: ArrayBuffer[] = [];
  for (let from = 0; from < length; from += perFrame) {
    const size = Math.min(perFrame, length - from);
    const frame = new DataView(new ArrayBuffer(size * 2));
    for (let i = 0; i < size; i++) {
      let sum = 0;
      for (const channel of channels) sum += channel[from + i]!;
      const v = Math.max(-1, Math.min(1, sum / channels.length));
      frame.setInt16(i * 2, v < 0 ? v * 32768 : v * 32767, true);
    }
    frames.push(frame.buffer);
  }
  return frames;
}

function minutes(ms: number): string {
  const n = Math.round(ms / 60000);
  return n === 1 ? "1 minute" : `${n} minutes`;
}

function tooLarge(most: number): string {
  return `This file is too large. At most ${Math.floor(most / 1024 / 1024)} MB can be opened here.`;
}

export function tooLong(lengthMs: number, limitMs: number): string {
  if (lengthMs <= limitMs) return "";
  return `This recording is about ${minutes(lengthMs)} long. `
    + `At most ${minutes(limitMs)} can be read from a file here.`;
}

function lengthOf(file: Blob): Promise<number> {
  const url = URL.createObjectURL(file);
  const probe = document.createElement("audio");
  return new Promise<number>((done) => {
    const timer = window.setTimeout(() => done(0), 4000);
    const answer = () => {
      window.clearTimeout(timer);
      done(Number.isFinite(probe.duration) ? probe.duration * 1000 : 0);
    };
    probe.addEventListener("loadedmetadata", answer);
    probe.addEventListener("error", answer);
    probe.preload = "metadata";
    probe.src = url;
    probe.load();
  }).finally(() => {
    probe.removeAttribute("src");
    probe.load();
    URL.revokeObjectURL(url);
  });
}

async function decode(file: Blob, limitMs: number): Promise<Opened> {
  if (file.size > DECODE_BYTES) throw new Error(tooLarge(DECODE_BYTES));
  const plain = readWav(await file.arrayBuffer());
  const early = tooLong(plain ? plain.ms : await lengthOf(file), limitMs);
  if (early) throw new Error(early);
  if (plain) return { frames: pcmFrames([plain.samples()]) };
  const bytes = await file.arrayBuffer();
  const sound = await new OfflineAudioContext(1, 1, WORDS_RATE).decodeAudioData(bytes).catch(() => {
    throw new Error("This file is not a recording this browser can read.");
  });
  const late = tooLong(sound.duration * 1000, limitMs);
  if (late) throw new Error(late);
  const channels = [...Array(sound.numberOfChannels).keys()].map((i) => sound.getChannelData(i));
  return { frames: pcmFrames(channels) };
}

export async function openRecording(
  file: File,
  service: Service,
  wire: Wire,
  signal: AbortSignal,
): Promise<Opened> {
  const whole = wholeType(file);
  if (!whole) return decode(file, SESSION_MS);
  const most = (service.state === "ready" && service.limits.file?.bytes) || FILE_BYTES;
  if (file.size > most) throw new Error(tooLarge(most));
  return wire.send(file, whole, signal);
}
