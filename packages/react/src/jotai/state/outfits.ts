import { atom } from "jotai";
import type { AriaClient } from "figaro-forms/aria";
import { clientAtom } from "./route";

interface OutfitsReply {
  readonly default?: string;
  readonly names?: readonly string[];
  readonly outfits?: readonly { readonly name: string }[];
}

export interface Outfits {
  readonly names: readonly string[] | undefined;
  readonly byDefault: string;
  readonly error: string;
}

const NONE: Outfits = { names: undefined, byDefault: "", error: "" };

const told = atom<{ readonly client: AriaClient; readonly list: Outfits } | undefined>(undefined);

export const outfitListAtom = atom((get): Outfits => {
  const last = get(told);
  return last && last.client === get(clientAtom) ? last.list : NONE;
});

export const loadOutfitsAtom = atom(null, async (get, set): Promise<readonly string[] | undefined> => {
  const client = get(clientAtom);
  if (!client) return undefined;
  try {
    const reply = await client.connection.call<OutfitsReply>("angelus.outfits", {});
    const names = reply.outfits?.map((o) => o.name) ?? reply.names ?? [];
    set(told, { client, list: { names, byDefault: reply.default ?? "", error: "" } });
    return names;
  } catch (err) {
    const error = err instanceof Error && err.message ? err.message : "network";
    set(told, (last) => ({ client, list: { ...(last?.client === client ? last.list : NONE), error } }));
    return undefined;
  }
});

export const knownOutfitsAtom = atom(null, async (get, set): Promise<readonly string[] | undefined> => get(outfitListAtom).names ?? set(loadOutfitsAtom));

const USED_KEY = "fw.outfits.used";
const USED_KEPT = 8;

function readUsed(): readonly string[] {
  try {
    return (window.localStorage.getItem(USED_KEY) ?? "").split(" ").filter(Boolean);
  } catch {
    return [];
  }
}

const used = atom(readUsed());

export const usedOutfitsAtom = atom(
  (get) => get(used),
  (get, set, names: readonly string[]) => {
    if (!names.length) return;
    const next = [...new Set([...names, ...get(used)])].slice(0, USED_KEPT);
    set(used, next);
    try {
      window.localStorage.setItem(USED_KEY, next.join(" "));
    } catch {
      return;
    }
  },
);
