import { atom } from "jotai";
import { AudioSession } from "../lib/audio-session";
import { beginAction } from "../telemetry/trace";
import { speech } from "../audio/speech";
import { voce } from "../audio/voce";
import { sessionId } from "../telemetry/session";
import { bootAtom } from "./boot";
import { attendedAtom } from "./route";
import type { InputSpeech } from "../audio/types";

function setPlatformSession(type: "playback"): void {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (!session) return;
  try {
    session.type = type;
  } catch {
    return;
  }
}

export function createAudioSession(): AudioSession {
  const session = new AudioSession({ setType: setPlatformSession });
  session.apply();
  return session;
}

export const audioSessionAtom = atom<AudioSession>(createAudioSession());

export const voiceAtom = atom(false);

export function unlockAudio(session: AudioSession): void {
  voce.unlock(window);
  session.apply();
}

export const toggleVoiceAtom = atom(null, (get, set, handsFreeLive: boolean) => {
  if (handsFreeLive) voce.unlock(window);
  else unlockAudio(get(audioSessionAtom));
  set(voiceAtom, !get(voiceAtom));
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
  unlockAudio(get(audioSessionAtom));
  const at = get(attendedAtom);
  beginAction("speak", at ? { "figaro.aria": at.aria } : {});
  get(voiceControlAtom)?.replay(turn, input);
});

export const speechTransportAtom = atom((get) => speech.gateway({ url: get(bootAtom).audioUrl, session: sessionId }));
