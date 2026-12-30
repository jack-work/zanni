import { atom } from "jotai";
import type { ComponentType } from "react";
import type { AriaClient } from "figaro-forms/aria";

export interface OrderPlace {
  readonly Count: ComponentType;
  readonly placeOf: (aria: string) => string;
}

export interface Boot {
  readonly stores: Readonly<Record<string, AriaClient>>;
  readonly store: string;
  readonly audioUrl: string;
  readonly sttUrl: string;
  readonly attachUrl?: string;
  readonly mark: string;
  readonly landing?: boolean;
  readonly order?: OrderPlace;
  readonly Notify?: ComponentType;
}

export const bootAtom = atom<Boot>({ stores: {}, store: "local", audioUrl: "audio", sttUrl: "stt", mark: "" });
