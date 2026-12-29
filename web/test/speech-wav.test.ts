import { describe, expect, it } from "vitest";
import fixture from "./fixtures/speech-wav.json";
import { WORDS_RATE, readWav } from "../src/speech/wav";

interface Tone {
  readonly rate: number;
  readonly channels: number;
  readonly seconds: number;
  readonly hz: number;
  readonly level: number;
  readonly before?: number;
  readonly claims?: number;
  readonly format?: number;
  readonly bits?: number;
}

function written(tone: Tone): ArrayBuffer {
  const { rate, channels, seconds, hz, level, before = 0, claims, format = 1, bits = 16 } = tone;
  const extra = before ? 8 + before + (before % 2) : 0;
  const frames = rate * seconds;
  const size = frames * channels * 2;
  const view = new DataView(new ArrayBuffer(44 + extra + size));
  const word = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF");
  word(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, format, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint16(34, bits, true);
  if (before) {
    word(36, "LIST");
    view.setUint32(40, before, true);
  }
  word(36 + extra, "data");
  view.setUint32(40 + extra, claims ?? size, true);
  for (let i = 0; i < frames * channels; i++) {
    view.setInt16(44 + extra + i * 2, 32767 * level * Math.sin(2 * Math.PI * hz * Math.floor(i / channels) / rate), true);
  }
  return view.buffer;
}

describe("reading a WAV (fixtures/speech-wav.json)", () => {
  for (const row of fixture.rows as { name: string; file: Tone | null; want: { ms: number; level: number } | null }[]) {
    it(row.name, () => {
      const wav = readWav(row.file ? written(row.file) : new TextEncoder().encode("a letter, not a recording").buffer as ArrayBuffer);
      if (!row.want) {
        expect(wav).toBeNull();
        return;
      }
      const samples = wav!.samples();
      expect(wav!.ms).toBeCloseTo(row.want.ms, 3);
      expect(samples.length).toBe(row.want.ms / 1000 * WORDS_RATE);
      expect(samples.reduce((most, v) => Math.max(most, Math.abs(v)), 0)).toBeCloseTo(row.want.level, 1);
    });
  }
});
