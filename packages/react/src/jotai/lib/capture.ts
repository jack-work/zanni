import workletUrl from "../../../../../assets/figchat/pcm-worklet.js?url";
import type { Media } from "./mic";

export interface Capture {
  stop(): void;
}

type Ctor = typeof AudioContext;

function audioContext(): Ctor | undefined {
  return typeof window === "undefined" ? undefined : window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext;
}

export function browserMedia(): Media {
  const Ctx = audioContext();
  return {
    devices: typeof navigator === "undefined" ? undefined : navigator.mediaDevices,
    streaming: !!Ctx && typeof AudioWorkletNode !== "undefined" && typeof WebSocket !== "undefined",
  };
}

export function openAudio(): AudioContext | null {
  const Ctx = audioContext();
  if (!Ctx) return null;
  const ctx = new Ctx({ latencyHint: "interactive" });
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  return ctx;
}

export async function captureFrames(stream: MediaStream, onFrame: (pcm: ArrayBuffer, level: number) => void, opened: AudioContext | null = null): Promise<Capture> {
  const ctx = opened ?? openAudio()!;
  await ctx.audioWorklet.addModule(workletUrl);
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "figchat-pcm", { numberOfInputs: 1, numberOfOutputs: 1 });
  const mute = ctx.createGain();
  mute.gain.value = 0;
  node.port.onmessage = (ev: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => onFrame(ev.data.pcm, ev.data.level);
  source.connect(node);
  node.connect(mute);
  mute.connect(ctx.destination);
  if (ctx.state === "suspended") await ctx.resume();
  return {
    stop() {
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
      mute.disconnect();
      void ctx.close();
    },
  };
}
