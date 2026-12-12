import { atom } from "jotai";

export const handsFreeAtom = atom(false);

export const toggleHandsFreeAtom = atom(null, (get, set) => {
  set(handsFreeAtom, !get(handsFreeAtom));
});
