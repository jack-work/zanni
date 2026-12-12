import { atom } from "jotai";
import { sessionUrl } from "../telemetry/session";
import { OtlpHandsFreeProbe } from "../telemetry/handsfree";
import { browserMedia, captureFrames, openAudio } from "../lib/capture";
import { canRecord } from "../lib/mic";
import { HandsFree, handsFreeSocketUrl, type HandsFreeSnapshot, type SocketLike } from "../lib/handsfree";
import { bootAtom } from "./boot";
import { draftAtom, holdSpoken, keyOf } from "./composer";
import { attendedAtom } from "./route";

export const handsFreeAtom = atom<HandsFreeSnapshot>({ state: canRecord(browserMedia()) ? "off" : "unsupported", msg: 0, preview: "", note: "", stop: null });
export const handsFreeKeyAtom = atom("");
export const handsFreeSentAtom = atom(0);
const controller = atom<HandsFree | null>(null);

export function handsFreeLive(state: HandsFreeSnapshot["state"]): boolean {
  return state === "asking" || state === "listening" || state === "closing";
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

let opened: AudioContext | null = null;

function leaveOnHide(hf: HandsFree): () => void {
  const hidden = () => {
    if (document.visibilityState === "hidden") hf.off();
  };
  const gone = () => hf.off();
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
    hf.off();
    return;
  }
  if (!at || get(handsFreeAtom).state === "unsupported") return;
  if (opened) void opened.close().catch(() => {});
  opened = openAudio();
  if (!hf) {
    const stt = get(bootAtom).sttUrl;
    hf = new HandsFree({
      media: browserMedia(),
      open: (target) => new WebSocket(sessionUrl(handsFreeSocketUrl(stt, target, navigator.language || "en-US")).href) as unknown as SocketLike,
      capture: (stream, onFrame) => {
        const ctx = opened;
        opened = null;
        return captureFrames(stream, onFrame, ctx);
      },
      recording: (on) => {
        platformSession(on ? "play-and-record" : "auto");
        if (!on && opened) {
          void opened.close().catch(() => {});
          opened = null;
        }
      },
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (id) => window.clearTimeout(id as number),
      probe: new OtlpHandsFreeProbe(),
    });
    let unhide: (() => void) | null = null;
    const made = hf;
    hf.subscribe((snap) => {
      set(handsFreeAtom, snap);
      if (handsFreeLive(snap.state) && !unhide) unhide = leaveOnHide(made);
      if (!handsFreeLive(snap.state) && unhide) {
        unhide();
        unhide = null;
      }
    });
    set(controller, hf);
  }
  const key = keyOf(at.store, at.aria);
  set(handsFreeKeyAtom, key);
  hf.on(key, {
    sent: () => set(handsFreeSentAtom, (n) => n + 1),
    keep: (text) => {
      holdSpoken(key);
      set(draftAtom(key), (draft) => (draft.trim() ? draft.replace(/\s*$/, " ") : "") + text);
    },
  });
});

export const stopHandsFreeAtom = atom(null, (get) => {
  get(controller)?.off();
});

export const clearHandsFreeAtom = atom(null, (get) => {
  get(controller)?.clear();
});
