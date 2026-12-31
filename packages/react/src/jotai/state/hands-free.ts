import { atom } from "jotai";
import { sessionUrl } from "../telemetry/session";
import { OtlpHandsFreeProbe } from "../telemetry/handsfree";
import { browserMedia, canRecord, captureFrames, openAudio, type AudioSession } from "../../speech";
import { openPlayback } from "../lib/playback";
import { HandsFree, PROBE_STREAM, ZERO_PCM, handsFreeSayUrl, handsFreeSocketUrl, probeHandsFree, type CapturePlan, type EndReason, type ReleaseGap, type HandsFreeSnapshot, type SessionType, type SocketLike } from "../lib/handsfree";
import { audioSessionAtom } from "./audio";
import { bootAtom } from "./boot";
import { draftAtom, holdSpoken, keyOf } from "./composer";
import { attendedAtom } from "./route";
import { turnsAtom } from "./aria";

export const handsFreeAtom = atom<HandsFreeSnapshot>({ state: canRecord(browserMedia()) ? "off" : "unsupported", msg: 0, preview: "", note: "", stop: null, end: "", ends: 0, sending: false, tailMs: 0, awaiting: "", replyAfter: -1, capture: ZERO_PCM, needsTap: false });
export const handsFreeKeyAtom = atom("");
export const handsFreeSentAtom = atom(0);
export const handsFreeAdvertisedAtom = atom(false);
export const handsFreeRefusedAtom = atom(false);
export const handsFreeOfferedAtom = atom((get) => get(handsFreeAdvertisedAtom) && !get(handsFreeRefusedAtom));
export const handsFreeUsableAtom = atom((get) => get(handsFreeOfferedAtom) && !!get(attendedAtom) && get(handsFreeAtom).state !== "unsupported");
const controller = atom<HandsFree | null>(null);

function gapOf(v: string | null): ReleaseGap {
  return v === "fill" || v === "retire" ? v : ZERO_PCM.gap;
}

export function capturePlanOf(search: string): CapturePlan {
  const q = new URLSearchParams(search);
  return {
    capture: q.get("hf-capture") === "release" ? "release" : ZERO_PCM.capture,
    gap: gapOf(q.get("hf-gap")),
  };
}

export const handsFreeCaptureAtom = atom<CapturePlan>(typeof location === "undefined" ? ZERO_PCM : capturePlanOf(location.search));

export const REPROBE_MS = 30000;
const offerProbe = atom({ at: Number.NEGATIVE_INFINITY, busy: false });

export const askHandsFreeOfferAtom = atom(null, (get, set, target: string) => {
  const { audioUrl, sttUrl } = get(bootAtom);
  if (!audioUrl || !sttUrl) return;
  const last = get(offerProbe);
  if (last.busy || get(handsFreeAdvertisedAtom) || performance.now() - last.at < REPROBE_MS) return;
  set(offerProbe, { at: performance.now(), busy: true });
  const stt = get(bootAtom).sttUrl;
  const open = (url: URL) => new WebSocket(sessionUrl(url).href) as unknown as SocketLike;
  const upgrade = () => {
    const url = handsFreeSocketUrl(stt, target, navigator.language || "en-US");
    url.searchParams.set("reply_stream", PROBE_STREAM);
    return open(url);
  };
  const done = (offered: boolean) => {
    set(handsFreeAdvertisedAtom, offered);
    set(offerProbe, { at: performance.now(), busy: false });
  };
  probeHandsFree(() => open(handsFreeSayUrl(stt, target)), upgrade, (fn, ms) => window.setTimeout(fn, ms), (id) => window.clearTimeout(id as number)).then(done, () => done(false));
});

export function handsFreeLive(state: HandsFreeSnapshot["state"]): boolean {
  return state === "asking" || state === "listening" || state === "speaking" || state === "muted";
}

const REPLY_CLIP = "hands-free-reply";

export function handsFreeSessionOwner(session: AudioSession): (type: SessionType) => void {
  return (type) => {
    if (type === "play-and-record") {
      session.record(true);
      session.clip(REPLY_CLIP, false);
      return;
    }
    session.clip(REPLY_CLIP, type === "playback");
    session.record(false);
  };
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
  if (!at || !get(handsFreeUsableAtom)) return;
  if (!hf) {
    const stt = get(bootAtom).sttUrl;
    const session = get(audioSessionAtom);
    hf = new HandsFree({
      media: browserMedia(),
      openAudio,
      openPlayback,
      openSay: (target) => new WebSocket(sessionUrl(handsFreeSayUrl(stt, target)).href) as unknown as SocketLike,
      open: (target, replyStream) => new WebSocket(sessionUrl(handsFreeSocketUrl(stt, target, navigator.language || "en-US", document.baseURI, replyStream)).href) as unknown as SocketLike,
      capture: (stream, onFrame, audio) => captureFrames(stream, onFrame, audio as AudioContext),
      watch: watchPage,
      audioSession: handsFreeSessionOwner(session),
      refused: () => set(handsFreeRefusedAtom, true),
      unavailable: () => set(handsFreeCaptureAtom, ZERO_PCM),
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
  }, latest, get(handsFreeCaptureAtom));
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
