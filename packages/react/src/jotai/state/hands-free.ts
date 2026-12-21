import { atom } from "jotai";
import { sessionUrl } from "../telemetry/session";
import { OtlpHandsFreeProbe } from "../telemetry/handsfree";
import { browserMedia, captureFrames, openAudio } from "../lib/capture";
import { openPlayback } from "../lib/playback";
import { canRecord } from "../lib/mic";
import { HandsFree, handsFreeSayUrl, handsFreeSocketUrl, type EndReason, type HandsFreeSnapshot, type SessionType, type SocketLike } from "../lib/handsfree";
import type { AudioSession } from "../lib/audio-session";
import { audioSessionAtom } from "./audio";
import { bootAtom } from "./boot";
import { draftAtom, holdSpoken, keyOf } from "./composer";
import { attendedAtom } from "./route";
import { turnsAtom } from "./aria";

export const handsFreeAtom = atom<HandsFreeSnapshot>({ state: canRecord(browserMedia()) ? "off" : "unsupported", msg: 0, preview: "", note: "", stop: null, end: "", ends: 0, sending: false, tailMs: 0, awaiting: "", replyAfter: -1, needsTap: false });
export const handsFreeKeyAtom = atom("");
export const handsFreeSentAtom = atom(0);
const controller = atom<HandsFree | null>(null);

export function handsFreeLive(state: HandsFreeSnapshot["state"]): boolean {
  return state === "asking" || state === "listening" || state === "speaking" || state === "muted";
}

export function handsFreeSessionOwner(session: AudioSession): (type: SessionType) => void {
  return (type) => session.record(type === "play-and-record");
}

function watchPage(exit: (reason: EndReason) => void): () => void {
  const hidden = () => {
    if (document.visibilityState === "hidden") exit("hidden");
  };
  const gone = () => exit("pagehide");
  window.addEventListener("pagehide", gone);
  document.addEventListener("visibilitychange", hidden);
  return () => {
    window.removeEventListener("pagehide", gone);
    document.removeEventListener("visibilitychange", hidden);
  };
}

export const toggleHandsFreeAtom = atom(null, (get, set) => {
  const at = get(attendedAtom);
  let hf = get(controller);
  if (hf && handsFreeLive(hf.snapshot().state)) {
    hf.dispose("stop");
    return;
  }
  if (!at || get(handsFreeAtom).state === "unsupported") return;
  if (!hf) {
    const stt = get(bootAtom).sttUrl;
    const session = get(audioSessionAtom);
    hf = new HandsFree({
      media: browserMedia(),
      openAudio,
      openPlayback,
      openSay: (target) => new WebSocket(sessionUrl(handsFreeSayUrl(stt, target)).href) as unknown as SocketLike,
      open: (target) => new WebSocket(sessionUrl(handsFreeSocketUrl(stt, target, navigator.language || "en-US")).href) as unknown as SocketLike,
      capture: (stream, onFrame, audio) => captureFrames(stream, onFrame, audio as AudioContext),
      watch: watchPage,
      audioSession: handsFreeSessionOwner(session),
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (id) => window.clearTimeout(id as number),
      now: () => performance.now(),
      probe: () => new OtlpHandsFreeProbe(),
    });
    hf.subscribe((snap) => set(handsFreeAtom, snap));
    set(controller, hf);
  }
  const key = keyOf(at.store, at.aria);
  set(handsFreeKeyAtom, key);
  const latest = get(turnsAtom(at.client, at.aria)).reduce((m, t) => Math.max(m, t.turn), -1);
  hf.on(key, {
    sent: () => set(handsFreeSentAtom, (n) => n + 1),
    keep: (text) => {
      holdSpoken(key);
      set(draftAtom(key), (draft) => (draft.trim() ? draft.replace(/\s*$/, " ") : "") + text);
    },
  }, latest);
});

export const endHandsFreeAtom = atom(null, (get, _set, reason: EndReason) => {
  get(controller)?.dispose(reason);
});

export const clearHandsFreeAtom = atom(null, (get) => {
  get(controller)?.clear();
});

export const speakHandsFreeAtom = atom(null, (get, _set, turn: number) => {
  get(controller)?.speak(turn);
});

export const stopReadingAtom = atom(null, (get) => {
  get(controller)?.stopReading();
});

export const resumeHandsFreeAtom = atom(null, (get) => {
  get(controller)?.resumeAudio();
});

export const muteHandsFreeAtom = atom(null, (get) => {
  const hf = get(controller);
  if (!hf) return;
  if (hf.snapshot().state === "muted") hf.unmute();
  else hf.mute();
});
