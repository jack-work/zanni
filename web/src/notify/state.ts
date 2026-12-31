import { atom } from "jotai";
import type { Notify } from "./calls";
import type { Can } from "./phone";

export interface Standing {
  readonly state?: Notify;
  readonly own?: string;
  readonly broke?: string;
  readonly readAt?: number;
}

const FRESH_MS = 10_000;

export const isFresh = ({ readAt }: Standing, now = Date.now()): boolean =>
  readAt !== undefined && now - readAt < FRESH_MS;

export const standingAtom = atom<Standing>({});

export function standingWords(
  { state, own, broke }: Standing,
  able: Can,
  device: string,
): string {
  if (able === "home-screen") return "Rings only from the Home Screen";
  if (able === "never") return "This browser can not ring";
  if (able === "refused") return "Not allowed on this device";
  if (!state) return broke?.split(". ")[0] ?? "Asking";
  const here = /^i(Phone|Pad)$/.test(device) ? "on this " + device : "here";
  if (!state.devices.some((d) => d.id === own && d.on)) return "Silent " + here;
  if (!state.kinds.some((k) => k.on)) return "Nothing is chosen to ring";
  return "Rings " + here + (state.night.on ? ", quiet from " + state.night.from : "");
}
