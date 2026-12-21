import type { Playback } from "./handsfree-say";

type Ctor = typeof AudioContext;

function audioContext(): Ctor | undefined {
  return typeof window === "undefined" ? undefined : window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext;
}

export function openPlayback(): Playback | null {
  const Ctx = audioContext();
  if (!Ctx) return null;
  const ctx = new Ctx({ latencyHint: "interactive" });
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  const live = new Set<AudioScheduledSourceNode>();
  const play = (node: AudioScheduledSourceNode, at: number, until: number) => {
    live.add(node);
    node.onended = () => live.delete(node);
    node.start(Math.max(ctx.currentTime, at / 1000));
    node.stop(Math.max(ctx.currentTime, until / 1000));
  };
  return {
    get state() {
      return ctx.state;
    },
    resume: () => ctx.resume(),
    get outputLatencyMs() {
      return ((ctx.outputLatency || 0) + (ctx.baseLatency || 0)) * 1000;
    },
    now: () => ctx.currentTime * 1000,
    schedule(pcm, rate, at) {
      const samples = new Int16Array(pcm);
      if (!samples.length) return at;
      const buffer = ctx.createBuffer(1, samples.length, rate);
      const out = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) out[i] = samples[i]! / 32768;
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.connect(ctx.destination);
      const end = at + (samples.length / rate) * 1000;
      play(node, at, end);
      return end;
    },
    tick(at) {
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      tone.frequency.value = 880;
      const t = Math.max(ctx.currentTime, at / 1000);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.12, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      tone.connect(gain);
      gain.connect(ctx.destination);
      play(tone, at, at + 120);
      return () => {
        try {
          tone.stop();
        } catch {
          return;
        }
      };
    },
    stop() {
      for (const node of live) {
        try {
          node.stop();
        } catch {
          continue;
        }
      }
      live.clear();
    },
    close() {
      void ctx.close().catch(() => {});
    },
  };
}
