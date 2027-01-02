import { shortId } from "../../index";
import { atom } from "jotai";
import { beginAction } from "../telemetry/trace";
import { RpcError } from "figaro-forms";
import type { AriaClient } from "figaro-forms/aria";
import { goAtom, clientAtom, storeNameAtom } from "./route";
import { rosterActionAtom } from "./roster";
import { bootAtom } from "./boot";
import { besideAtom, chatMenuAtom, pitSnapAtom, pitViewAtom, treeTakesFocusAtom } from "./pit";
import { chatMadeAtom } from "./made";
import { postAtom, takesIds } from "./outbox";
import { blamesOutfit, goneWords, plainRefusal, refusalKind, sortOutfits } from "../lib/outfit-words";
import { knownOutfitsAtom, usedOutfitsAtom } from "./outfits";
import { composerFocusAtom, composerNoteAtom, draftAtom, keyOf, type Done } from "./composer";

export interface NewFigaroState {
  readonly open: boolean;
  readonly creating: boolean;
  readonly note: string;
  readonly outfits: readonly string[];
  readonly outfitRefused: boolean;
}

const SHUT: NewFigaroState = { open: false, creating: false, note: "", outfits: [], outfitRefused: false };

export const newFigaroAtom = atom<NewFigaroState>(SHUT);

const DRAFT_KEY = "fw.new.draft";

function readDraft(): string {
  try {
    return window.localStorage.getItem(DRAFT_KEY) ?? "";
  } catch {
    return "";
  }
}

const draft = atom(readDraft());

export const newFigaroDraftAtom = atom(
  (get) => get(draft),
  (_get, set, text: string) => {
    set(draft, text);
    try {
      if (text) window.localStorage.setItem(DRAFT_KEY, text);
      else window.localStorage.removeItem(DRAFT_KEY);
    } catch {
      return;
    }
  },
);

const OUTFIT_KEY = "fw.new.outfit";

function readOutfit(): string {
  try {
    return window.localStorage.getItem(OUTFIT_KEY) ?? "";
  } catch {
    return "";
  }
}

const keptOutfit = atom(readOutfit());

export const newOutfitAtom = atom(
  (get) => get(keptOutfit),
  (_get, set, name: string) => {
    set(keptOutfit, name);
    try {
      if (name) window.localStorage.setItem(OUTFIT_KEY, name);
      else window.localStorage.removeItem(OUTFIT_KEY);
    } catch {
      return;
    }
  },
);

export const openNewFigaroAtom = atom(null, (get, set, asked?: string) => {
  set(newFigaroAtom, { ...SHUT, open: true, outfits: splitOutfits(asked || get(newOutfitAtom)) });
});

export const pickOutfitAtom = atom(null, (_get, set, name: string) => {
  set(newFigaroAtom, (s) => ({
    ...s,
    note: "",
    outfitRefused: false,
    outfits: !name ? [] : s.outfits.includes(name) ? s.outfits.filter((n) => n !== name) : [...s.outfits, name],
  }));
});

export const closeNewFigaroAtom = atom(null, (get, set) => {
  if (!get(newFigaroAtom).creating) set(newFigaroAtom, SHUT);
});

export const clearTheWayAtom = atom(null, (_get, set) => {
  set(pitSnapAtom, "closed");
  set(chatMenuAtom, false);
  set(closeNewFigaroAtom);
});

export function splitOutfits(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function createFigaro(client: AriaClient, outfits: readonly string[]): Promise<string> {
  const span = beginAction("create", { "figchat.outfits": String(outfits.length) });
  try {
    const made = await client.connection.call<{ figaro_id: string }>("figaro.create", outfits.length ? { outfits } : {});
    span.end();
    return made.figaro_id;
  } catch (err) {
    span.end(err, err instanceof RpcError ? { "figchat.refusal": refusalKind(err.message), "figchat.rpc_code": err.code } : {});
    throw err;
  }
}

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export interface NewChat {
  readonly outfits: readonly string[];
  readonly text: string;
  readonly kept?: boolean;
}

export type Made = Done & { readonly outfitRefused?: boolean };

export const mintFigaroAtom = atom(null, async (get, set, req: NewChat): Promise<Made> => {
  const client = get(clientAtom);
  const store = get(storeNameAtom);
  if (!client) return { ok: false, why: "Not created: no store." };
  const names = req.kept && req.outfits.length ? await set(knownOutfitsAtom) : undefined;
  const { here, gone } = sortOutfits(req.outfits, names);
  let id: string;
  try {
    id = await createFigaro(client, here);
  } catch (err) {
    const why = reason(err);
    return { ok: false, why: "Not created: " + plainRefusal(why), outfitRefused: here.length > 0 && blamesOutfit(why) };
  }
  set(usedOutfitsAtom, here);
  if (gone.length) set(composerNoteAtom, { key: keyOf(store, id), note: goneWords(gone) });
  const text = req.text.trim();
  set(chatMadeAtom, { store, id, name: text });
  void set(rosterActionAtom, "refresh");
  set(goAtom, { store, aria: id });
  if (text && takesIds(client)) set(postAtom, { client, store, aria: id }, text);
  else if (text) {
    try {
      await client.peek(id).qua(text);
    } catch (err) {
      const key = keyOf(store, id);
      set(draftAtom(key), text);
      set(composerNoteAtom, { key, note: "Not sent: " + reason(err) });
      return { ok: true, done: "Created " + shortId(id) + "; its first message was not sent." };
    }
  }
  return { ok: true, done: "Created " + shortId(id) + "." };
});

export const createFigaroAtom = atom(null, async (get, set, req: { text: string; bare?: boolean }) => {
  const sheet = get(newFigaroAtom);
  if (sheet.creating) return;
  const outfits = req.bare ? [] : sheet.outfits;
  set(newFigaroAtom, { ...SHUT, open: true, creating: true, outfits });
  const made = await set(mintFigaroAtom, { outfits, text: req.text, kept: true });
  set(newFigaroAtom, made.ok ? SHUT : { ...SHUT, open: true, outfits, note: made.why, outfitRefused: !!made.outfitRefused });
  if (made.ok) set(newFigaroDraftAtom, "");
});

export const LANDING_OUTFIT = "landing";

export const landAtom = atom(null, async (get, set) => {
  const boot = get(bootAtom);
  const client = get(clientAtom);
  const store = get(storeNameAtom);
  if (!boot.landing || !client) return;
  set(bootAtom, { ...boot, landing: false });
  if (window.location.hash !== "") return;
  const id = await createFigaro(client, [LANDING_OUTFIT])
    .catch((err: unknown) => (blamesOutfit(reason(err)) ? createFigaro(client, []) : Promise.reject(err)))
    .catch(() => undefined);
  if (!id) return;
  if (!get(besideAtom)) {
    set(treeTakesFocusAtom, false);
    set(pitViewAtom, "tree");
    set(pitSnapAtom, "half");
  }
  set(chatMadeAtom, { store, id });
  void set(rosterActionAtom, "refresh");
  set(goAtom, { store, aria: id });
  set(composerFocusAtom, (n) => n + 1);
});
