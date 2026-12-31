import { atom } from "jotai";
import type { ComponentType } from "react";
import type { AriaClient } from "figaro-forms/aria";

export interface OrderPlace {
  readonly Count: ComponentType;
  readonly placeOf: (aria: string) => string;
}

export interface WaitsPlace {
  readonly person: string;
  readonly answerUrl: string | undefined;
  readonly Keep: ComponentType;
}

export interface NotifyPlace {
  readonly Says: ComponentType;
  readonly View: ComponentType;
  readonly known: boolean;
  readonly ask: () => Promise<boolean>;
  readonly ringsHere: () => Promise<boolean>;
  readonly silenceHere: () => Promise<boolean>;
}

export interface LookPlace {
  readonly Says: ComponentType;
  readonly View: ComponentType;
}

export interface LinePlace {
  readonly dialNow: () => void;
  readonly rests: () => boolean;
  readonly onRest: (heed: () => void) => () => void;
}

export interface Boot {
  readonly stores: Readonly<Record<string, AriaClient>>;
  readonly store: string;
  readonly audioUrl: string;
  readonly sttUrl: string;
  readonly attachUrl?: string;
  readonly pictureUrl?: string;
  readonly fileSite?: string;
  readonly mark: string;
  readonly landing?: boolean;
  readonly order?: OrderPlace;
  readonly waits?: WaitsPlace;
  readonly notify?: NotifyPlace;
  readonly look?: LookPlace;
  readonly line?: LinePlace;
  readonly signOut?: string;
}

export const bootAtom = atom<Boot>({ stores: {}, store: "local", audioUrl: "audio", sttUrl: "stt", mark: "" });

export const waitsListAtom = atom<{ readonly List?: ComponentType<{ turn: number }> }>({});
export const waitsReadAtom = atom(false);

const notifyAnswer = atom<boolean | undefined>(undefined);

export const notifyHereAtom = atom((get) => get(notifyAnswer) ?? get(bootAtom).notify?.known ?? false);

export const askNotifyHereAtom = atom(null, async (get, set) => {
  const { notify } = get(bootAtom);
  if (notify) set(notifyAnswer, await notify.ask());
});
