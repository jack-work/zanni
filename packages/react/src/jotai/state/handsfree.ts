import { atom } from "jotai";
import { sessionUrl } from "../telemetry/session";
import { captureFrames, browserMedia } from "../lib/capture";
import { canRecord } from "../lib/mic";
import type { HandsFree, HandsFreeSnapshot, SocketLike } from "../lib/handsfree";
import { bootAtom } from "./boot";
import { draftAtom, keyOf } from "./composer";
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

export const toggleHandsFreeAtom = atom(null, async (get, set) => {
  const at = get(attendedAtom);
  let hf = get(controller);
  if (hf && handsFreeLive(hf.snapshot().state)) {
    hf.off();
    return;
  }
  if (!at) return;
  if (!hf) {
    const stt = get(bootAtom).sttUrl;
    const { HandsFree, handsFreeSocketUrl } = await import("../lib/handsfree");
    const { OtlpHandsFreeProbe } = await import("../telemetry/handsfree");
    hf = get(controller) ?? new HandsFree({
      media: browserMedia(),
      open: (target) => new WebSocket(sessionUrl(handsFreeSocketUrl(stt, target, navigator.language || "en-US")).href) as unknown as SocketLike,
      capture: captureFrames,
      recording: (on) => platformSession(on ? "play-and-record" : "auto"),
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (id) => window.clearTimeout(id as number),
      probe: new OtlpHandsFreeProbe(),
    });
    if (get(controller) !== hf) {
      hf.subscribe((snap) => set(handsFreeAtom, snap));
      set(controller, hf);
    }
  }
  const key = keyOf(at.store, at.aria);
  set(handsFreeKeyAtom, key);
  hf.on(key, {
    sent: () => set(handsFreeSentAtom, (n) => n + 1),
    keep: (text) => set(draftAtom(key), (draft) => (draft.trim() ? draft.replace(/\s*$/, " ") : "") + text),
  });
});

export const stopHandsFreeAtom = atom(null, (get) => {
  get(controller)?.off();
});

export const clearHandsFreeAtom = atom(null, (get) => {
  get(controller)?.clear();
});
