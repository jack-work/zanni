import { execFileSync } from "node:child_process";

const EMPTY = 0.3, STRIP = [10, 34];

export function emptyCards(video, frames, width, height) {
  const size = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", video]).toString().split(",").map(Number);
  const [w, h] = size, raw = execFileSync("ffmpeg", ["-v", "error", "-i", video, "-fps_mode", "passthrough", "-pix_fmt", "gray", "-f", "rawvideo", "-"], { maxBuffer: 2 ** 31 - 1 });
  const byClock = new Map(frames.map((f) => [f.n & 0xffff, f])), sx = w / width, sy = h / height;
  const looks = new Map(), pictures = new Map();
  for (let i = 0; (i + 1) * w * h <= raw.length; i++) {
    const at = raw.subarray(i * w * h, (i + 1) * w * h);
    let n = 0;
    for (let k = 0; k < 16; k++) if (at[3 * w + Math.round((12 + 24 * k) * sx)] > 128) n |= 1 << k;
    const f = byClock.get(n);
    if (!f) continue;
    const covers = [n - 1, n, n + 1].flatMap((k) => byClock.get(k & 0xffff)?.covers ?? []);
    pictures.set(f.phase, (pictures.get(f.phase) ?? 0) + 1);
    for (const [id, x, y, cw, zoom, solid] of f.cards) {
      const x0 = Math.round((x + 10 * zoom) * sx), x1 = Math.round((x + cw - 10 * zoom) * sx);
      const y0 = Math.round((y + STRIP[0] * zoom) * sy), y1 = Math.round((y + STRIP[1] * zoom) * sy);
      if (!solid || x0 < 0 || x1 > w || y0 < f.top * sy || y1 > f.foot * sy || x1 - x0 < 60) continue;
      if (covers.some(([l, t, r, b]) => l * sx < x1 && r * sx > x0 && t * sy < y1 && b * sy > y0)) continue;
      const tones = new Uint32Array(256);
      for (let q = y0; q < y1; q++) for (let p = x0; p < x1; p++) tones[at[q * w + p]]++;
      const ground = tones.indexOf(Math.max(...tones));
      let ink = 0;
      for (let t = 0; t < 256; t++) if (Math.abs(t - ground) > 50) ink += tones[t];
      if (!looks.has(id)) looks.set(id, []);
      looks.get(id).push({ picture: i, phase: f.phase, ink: ink / ((x1 - x0) * (y1 - y0)), t: f.t });
    }
  }
  const empty = [];
  for (const [id, all] of looks) {
    const still = all.map((l) => l.ink).sort((a, b) => a - b)[Math.floor(all.length * 0.6)];
    if (still < 0.01) { empty.push({ id, phase: "never seen with its words", picture: all[0].picture }); continue; }
    for (const l of all) if (l.ink < still * EMPTY) empty.push({ id, phase: l.phase, picture: l.picture });
  }
  return { empty, pictures, judged: [...looks.values()].reduce((n, l) => n + l.length, 0), cards: looks.size };
}
