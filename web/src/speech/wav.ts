export const WORDS_RATE = 16000;

export interface Wav {
  readonly ms: number;
  samples(): Float32Array;
}

function tag(view: DataView, at: number): string {
  return String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)));
}

function averaged(view: DataView, rate: number, channels: number): Float32Array {
  const frames = Math.floor(view.byteLength / 2 / channels);
  const step = rate / WORDS_RATE;
  const out = new Float32Array(Math.floor(frames / step));
  for (let i = 0; i < out.length; i++) {
    const from = Math.floor(i * step);
    const to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let n = from * channels; n < to * channels; n++) sum += view.getInt16(n * 2, true);
    out[i] = sum / ((to - from) * channels) / 32768;
  }
  return out;
}

export function readWav(bytes: ArrayBuffer): Wav | null {
  const view = new DataView(bytes);
  if (view.byteLength < 12 || tag(view, 0) !== "RIFF" || tag(view, 8) !== "WAVE") return null;
  let rate = 0;
  let channels = 0;
  for (let at = 12; at + 8 <= view.byteLength;) {
    const name = tag(view, at);
    const size = Math.min(view.getUint32(at + 4, true), view.byteLength - at - 8);
    if (name === "fmt " && size >= 16) {
      if (view.getUint16(at + 8, true) !== 1 || view.getUint16(at + 22, true) !== 16) return null;
      channels = view.getUint16(at + 10, true);
      rate = view.getUint32(at + 12, true);
    } else if (name === "data") {
      if (!rate || !channels) return null;
      const sound = new DataView(bytes, at + 8, size);
      return {
        ms: size / 2 / channels / rate * 1000,
        samples: () => averaged(sound, rate, channels),
      };
    }
    at += 8 + size + size % 2;
  }
  return null;
}
