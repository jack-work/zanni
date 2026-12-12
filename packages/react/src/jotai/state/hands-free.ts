import { atom } from "jotai";
import { sessionUrl } from "../telemetry/session";
import { OtlpHandsFreeProbe } from "../telemetry/handsfree";
import { browserMedia, captureFrames, openAudio } from "../lib/capture";
import { openPlayback } from "../lib/playback";
import { canRecord } from "../lib/mic";
import { HandsFree, handsFreeSayUrl, handsFreeSocketUrl, type EndReason, type HandsFreeSnapshot, type SocketLike } from "../lib/handsfree";
import { bootAtom } from "./boot";
import { draftAtom, holdSpoken, keyOf } from "./composer";
import { attendedAtom } from "./route";
import { turnsAtom } from "./aria";

export const handsFreeAtom = atom<HandsFreeSnapshot>({ state: canRecord(browserMedia()) ? "off" : "unsupported", msg: 0, preview: "", note: "", stop: null, end: "", ends: 0, sending: false, tailMs: 0 });
export const handsFreeKeyAtom = atom("");
export const handsFreeSentAtom = atom(0);
export const handsFreeAwaitAtom = atom<{ key: string; after: number; text: string } | null>(null);
const controller = atom<HandsFree | null>(null);

export function handsFreeLive(state: HandsFreeSnapshot["state"]): boolean {
  return state === "asking" || state === "listening" || state === "speaking" || state === "muted";
}

function platformSession(type: "play-and-record" | "auto"): void {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (!session) return;
  try {
    session.type = type;
  } catch {
    return;
  }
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
    hf = new HandsFree({
      media: browserMedia(),
      openAudio,
      openPlayback,
      openSay: (target) => new WebSocket(sessionUrl(handsFreeSayUrl(stt, target)).href) as unknown as SocketLike,
      open: (target) => new WebSocket(sessionUrl(handsFreeSocketUrl(stt, target, navigator.language || "en-US")).href) as unknown as SocketLike,
      capture: (stream, onFrame, audio) => captureFrames(stream, onFrame, audio as AudioContext),
      watch: watchPage,
      recording: (on) => platformSession(on ? "play-and-record" : "auto"),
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
  hf.on(key, {
    sent: (_msg, text) => {
      set(handsFreeSentAtom, (n) => n + 1);
      const turns = get(turnsAtom(at.client, at.aria));
      set(handsFreeAwaitAtom, { key, text, after: turns.reduce((m, t) => Math.max(m, t.turn), -1) });
    },
    keep: (text) => {
      holdSpoken(key);
      set(draftAtom(key), (draft) => (draft.trim() ? draft.replace(/\s*$/, " ") : "") + text);
    },
  });
});

export const endHandsFreeAtom = atom(null, (get, _set, reason: EndReason) => {
  get(controller)?.dispose(reason);
});

export const clearHandsFreeAtom = atom(null, (get) => {
  get(controller)?.clear();
});

export const speakHandsFreeAtom = atom(null, (get, set, turn: number) => {
  set(handsFreeAwaitAtom, null);
  get(controller)?.speak(turn);
});

export const stopReadingAtom = atom(null, (get) => {
  get(controller)?.stopReading();
});

export const muteHandsFreeAtom = atom(null, (get) => {
  const hf = get(controller);
  if (!hf) return;
  if (hf.snapshot().state === "muted") hf.unmute();
  else hf.mute();
});
