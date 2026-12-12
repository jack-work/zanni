import { atom } from "jotai";
import { audioSessionAtom, unlockAudio, voiceAtom } from "./audio";

export const handsFreeAtom = atom(false);

export const toggleHandsFreeAtom = atom(null, (get, set) => {
  const session = get(audioSessionAtom);
  unlockAudio(session);
  const next = !get(handsFreeAtom);
  set(handsFreeAtom, next);
  session.setHandsFree(next);
  if (next) set(voiceAtom, true);
});
