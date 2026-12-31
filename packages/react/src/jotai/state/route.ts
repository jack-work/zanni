import { atom } from "jotai";
import { flushSync } from "react-dom";
import type { AriaClient } from "figaro-forms/aria";
import { transition } from "../../index";
import { inOrder, parseRoute, routeFor, type Route } from "../lib/route";
import { bootAtom } from "./boot";

const hashAtom = atom(typeof window === "undefined" ? "" : window.location.hash);
hashAtom.onMount = (set) => {
  let last = window.location.hash;
  set(last);
  const read = () => {
    const next = window.location.hash;
    const crossing = !!parseRoute(last)?.aria !== !!parseRoute(next)?.aria;
    last = next;
    if (crossing) transition(() => flushSync(() => set(next)));
    else set(next);
  };
  window.addEventListener("hashchange", read);
  return () => window.removeEventListener("hashchange", read);
};

export const inOrderAtom = atom((get) => get(bootAtom).order !== undefined && inOrder(get(hashAtom)));

export const strayInOrderAtom = atom((get) => get(bootAtom).order === undefined && inOrder(get(hashAtom)));

const CHAT_KEY = "fw.chat";

const keptChat = (): string => {
  try {
    return window.sessionStorage.getItem(CHAT_KEY) || "#/";
  } catch {
    return "#/";
  }
};

const chatBase = atom<string | undefined>(undefined);

export const chatHashAtom = atom(
  (get) => get(chatBase) ?? keptChat(),
  (get, set, hash?: string) => {
    if (hash !== undefined) set(chatBase, hash);
    const behindOrder = hash === undefined ? get(chatBase) : undefined;
    try {
      if (behindOrder !== undefined) window.sessionStorage.setItem(CHAT_KEY, behindOrder);
      else if (hash !== undefined) window.sessionStorage.removeItem(CHAT_KEY);
    } catch {
      return;
    }
  },
);

chatHashAtom.onMount = () => {
  const leave = () => {
    const hash = window.location.hash;
    if (!parseRoute(hash)?.aria) return;
    try {
      window.sessionStorage.setItem(CHAT_KEY, hash);
    } catch {
      return;
    }
  };
  window.addEventListener("pagehide", leave);
  return () => window.removeEventListener("pagehide", leave);
};

export const routeAtom = atom<Route | null>((get) => {
  const hash = get(hashAtom);
  return parseRoute(inOrder(hash) ? (get(chatBase) ?? "") : hash);
});

export const goAtom = atom(null, (_get, set, to: { store: string; aria?: string; turn?: number } | null) => {
  window.location.hash = to ? routeFor(to.store, to.aria, to.turn) : "#/";
  set(hashAtom, window.location.hash);
});

export const storeNameAtom = atom((get) => get(routeAtom)?.store || get(bootAtom).store);

export const clientAtom = atom<AriaClient | null>((get) => get(bootAtom).stores[get(storeNameAtom)] ?? null);

export interface Attended {
  readonly client: AriaClient;
  readonly store: string;
  readonly aria: string;
  readonly turn: number | undefined;
}

export const attendedAtom = atom<Attended | null>((get) => {
  const r = get(routeAtom);
  const client = get(clientAtom);
  return r && r.aria && client ? { client, store: r.store, aria: r.aria, turn: r.turn } : null;
});

export const routeKindAtom = atom<"list" | "aria">((get) => (get(routeAtom)?.aria ? "aria" : "list"));
