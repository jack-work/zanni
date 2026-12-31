import { shortId } from "../../index";
import { atom } from "jotai";
import { beginAction } from "../telemetry/trace";
import type { AriaClient } from "figaro-forms/aria";
import { goAtom, clientAtom, storeNameAtom } from "./route";
import { rosterActionAtom } from "./roster";
import { bootAtom } from "./boot";
import { besideAtom, chatMenuAtom, pitSnapAtom, pitViewAtom, treeTakesFocusAtom } from "./pit";
import { chatMadeAtom } from "./made";
import { postAtom, takesIds } from "./outbox";
import { composerFocusAtom, composerNoteAtom, draftAtom, keyOf, type Done } from "./composer";

export interface NewFigaroState {
  readonly open: boolean;
  readonly creating: boolean;
  readonly note: string;
  readonly outfits?: string;
}

export const newFigaroAtom = atom<NewFigaroState>({ open: false, creating: false, note: "" });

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
  const outfits = asked || get(newOutfitAtom);
  set(newFigaroAtom, { open: true, creating: false, note: "", ...(outfits ? { outfits } : {}) });
});
export const closeNewFigaroAtom = atom(null, (get, set) => {
  if (!get(newFigaroAtom).creating) set(newFigaroAtom, { open: false, creating: false, note: "" });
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
  const span = beginAction("create");
  try {
    const made = await client.connection.call<{ figaro_id: string }>("figaro.create", outfits.length ? { outfits } : {});
    span.end();
    return made.figaro_id;
  } catch (err) {
    span.end(err);
    throw err;
  }
}

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export const mintFigaroAtom = atom(null, async (get, set, req: { outfits: string; text: string }): Promise<Done> => {
  const client = get(clientAtom);
  const store = get(storeNameAtom);
  if (!client) return { ok: false, why: "Not created: no store." };
  let id: string;
  try {
    id = await createFigaro(client, splitOutfits(req.outfits));
  } catch (err) {
    return { ok: false, why: "Not created: " + reason(err) };
  }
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

export const createFigaroAtom = atom(null, async (get, set, req: { outfits: string; text: string }) => {
  if (get(newFigaroAtom).creating) return;
  set(newFigaroAtom, { open: true, creating: true, note: "" });
  const made = await set(mintFigaroAtom, req);
  set(newFigaroAtom, made.ok ? { open: false, creating: false, note: "" } : { open: true, creating: false, note: made.why });
  if (made.ok) set(newFigaroDraftAtom, "");
});

export const LANDING_OUTFIT = "landing";
const OUTFIT_REFUSAL = /is not declared/;

export const landAtom = atom(null, async (get, set) => {
  const boot = get(bootAtom);
  const client = get(clientAtom);
  const store = get(storeNameAtom);
  if (!boot.landing || !client) return;
  set(bootAtom, { ...boot, landing: false });
  if (window.location.hash !== "") return;
  const id = await createFigaro(client, [LANDING_OUTFIT])
    .catch((err: unknown) => (OUTFIT_REFUSAL.test(reason(err)) ? createFigaro(client, []) : Promise.reject(err)))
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
