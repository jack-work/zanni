import { atom } from "jotai";
import { AudioSession, type PlatformType } from "../lib/audio-session";
import { beginAction } from "../telemetry/trace";
import { speech } from "../audio/speech";
import { voce } from "../audio/voce";
import { sessionId } from "../telemetry/session";
import { bootAtom } from "./boot";
import { attendedAtom } from "./route";
import type { InputSpeech } from "../audio/types";

function setPlatformSession(type: PlatformType): void {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (!session) return;
  try {
    session.type = type;
  } catch {
    return;
  }
}

export const audioSessionAtom = atom<AudioSession>(new AudioSession({ setType: setPlatformSession }));

export const voiceAtom = atom(false);

export const toggleVoiceAtom = atom(null, (get, set) => {
  const on = !get(voiceAtom);
  if (on) voce.unlock(window);
  else {
    get(audioSessionAtom).release();
    voce.rest(window);
  }
  set(voiceAtom, on);
});

export const speakingAtom = atom<{ aria: string; turn: number; node: number; chars: number | undefined } | null>(null);

export const cancelSpeechAtom = atom(0);

export interface VoiceControl {
  replay(turn: number, input?: InputSpeech): void;
  prepareInput?(): void;
}

export const voiceControlAtom = atom<VoiceControl | null>(null);
export const inputSpeechReadyAtom = atom(false);

export const replayAtom = atom(null, (get, _set, turn: number, input?: InputSpeech) => {
  if (input && !get(inputSpeechReadyAtom)) return;
  voce.unlock(window);
  const at = get(attendedAtom);
  beginAction("speak", at ? { "figaro.aria": at.aria } : {});
  get(voiceControlAtom)?.replay(turn, input);
});

export const speechTransportAtom = atom((get) => speech.gateway({ url: get(bootAtom).audioUrl, session: sessionId }));
