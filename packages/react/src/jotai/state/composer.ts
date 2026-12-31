import { atom, type PrimitiveAtom } from "jotai";
import { flushSync } from "react-dom";
import { transition, shortId } from "../../index";
import { cancelSpeechAtom, voiceAtom } from "./audio";
import { voce } from "../../speech";
import { goAtom, attendedAtom } from "./route";
import { rosterActionAtom } from "./roster";
import { chatMadeAtom } from "./made";
import { postAtom, takesIds } from "./outbox";
import { linkAtom } from "./aria";
import { bootAtom } from "./boot";
import { ForkedButUnsent } from "figaro-forms/aria";
import { ariaFactsAtom } from "figaro-forms/aria/jotai";
import { beginAction, traced } from "../telemetry/trace";
import { attachmentsAtom, clearAttachmentsAtom, quaWithAttachments, readyIdsAtom, spentAtom } from "./attach";

export const SAVE_DELAY_MS = 400;

export interface ComposerState {
  readonly sending: boolean;
  readonly forking: boolean;
  readonly note: string;
}

const idle: ComposerState = { sending: false, forking: false, note: "" };
const composers = new Map<string, PrimitiveAtom<ComposerState>>();
const drafts = new Map<string, PrimitiveAtom<string>>();

export function keyOf(store: string, aria: string): string {
  return store + "/" + aria;
}

export function ariaOf(key: string): string {
  return key.slice(key.indexOf("/") + 1);
}

export function composerAtom(key: string): PrimitiveAtom<ComposerState> {
  let a = composers.get(key);
  if (!a) {
    a = atom(idle);
    composers.set(key, a);
  }
  return a;
}

const storageKey = (key: string) => "fw.draft." + key;
const unsentKey = (key: string) => "fw.unsent." + key;

function readDraft(key: string): string {
  try {
    return window.localStorage.getItem(storageKey(key)) || window.localStorage.getItem(unsentKey(key)) || "";
  } catch {
    return "";
  }
}

function saveDraft(key: string, text: string): void {
  try {
    if (text) window.localStorage.setItem(storageKey(key), text);
    else {
      window.localStorage.removeItem(storageKey(key));
      window.localStorage.removeItem(unsentKey(key));
    }
  } catch {
    return;
  }
}

function holdUnsent(key: string, text: string): void {
  try {
    window.localStorage.setItem(unsentKey(key), text);
  } catch {
    return;
  }
}

function dropUnsent(key: string): void {
  try {
    window.localStorage.removeItem(unsentKey(key));
  } catch {
    return;
  }
}

const unsaved = new Map<string, string>();
const spoken = new Set<string>();

export function holdSpoken(key: string): void {
  spoken.add(key);
}

function flushDrafts(): void {
  for (const [key, text] of unsaved) saveDraft(key, text);
  unsaved.clear();
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushDrafts);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushDrafts();
  });
}

export function draftAtom(key: string): PrimitiveAtom<string> {
  let a = drafts.get(key);
  if (!a) {
    const base = atom(readDraft(key));
    let timer: ReturnType<typeof setTimeout> | undefined;
    a = atom(
      (get) => get(base),
      (_get, set, next: string | ((prev: string) => string)) => {
        const text = typeof next === "function" ? next(_get(base)) : next;
        set(base, text);
        if (spoken.delete(key)) return;
        if (timer) clearTimeout(timer);
        if (text === "") {
          timer = undefined;
          unsaved.delete(key);
          saveDraft(key, "");
        } else {
          unsaved.set(key, text);
          timer = setTimeout(() => {
            unsaved.delete(key);
            saveDraft(key, text);
          }, SAVE_DELAY_MS);
        }
      },
    ) as PrimitiveAtom<string>;
    drafts.set(key, a);
  }
  return a;
}

export const composerFocusAtom = atom(0);

const reason = (err: unknown): string => (err instanceof Error && err.message ? err.message : "network");

export const composerNoteAtom = atom(null, (_get, set, to: { key: string; note: string }) => {
  set(composerAtom(to.key), (s) => ({ ...s, note: to.note }));
});

const OFFLINE_NOTE = "Not connected. Reconnecting.";

export const lineBackAtom = atom(null, (_get, set, key: string) => {
  set(composerAtom(key), (s) => (s.note === OFFLINE_NOTE ? { ...s, note: "" } : s));
});

export const sendAtom = atom(null, async (get, set): Promise<boolean> => {
  const at = get(attendedAtom);
  if (!at) return false;
  const key = keyOf(at.store, at.aria);
  const comp = composerAtom(key);
  const draft = draftAtom(key);
  const text = get(draft).trim();
  const held = get(attachmentsAtom(key));
  if (get(comp).sending) return false;
  if (!text) {
    if (held.length) set(comp, (s) => ({ ...s, note: "Add a message to send the attachments with." }));
    return false;
  }
  if (takesIds(at.client) && get(linkAtom) !== "signedout") {
    const busy = held.find((a) => a.status !== "ready");
    if (busy) {
      set(comp, (s) => ({ ...s, note: busy.status === "failed" ? busy.name + ": " + busy.error + ". Remove it to send the rest." : "Wait for the upload to finish." }));
      return false;
    }
    if (get(voiceAtom)) voce.unlock(window);
    set(comp, (s) => ({ ...s, note: "" }));
    set(draft, "");
    set(clearAttachmentsAtom, key);
    set(postAtom, at, text, held);
    return true;
  }
  if (get(linkAtom) !== "live") {
    get(bootAtom).line?.dialNow();
    set(comp, (s) => ({ ...s, note: OFFLINE_NOTE }));
    return false;
  }
  if (get(voiceAtom)) voce.unlock(window);
  set(comp, (s) => ({ ...s, sending: true, note: "" }));
  const give = () => set(draft, (now) => (now === "" ? text : text + "\n\n" + now));
  set(draft, "");
  holdUnsent(key, text);
  try {
    return await traced("send", { "figaro.aria": at.aria }, async () => {
      if (held.length) {
        const got = await set(readyIdsAtom, key);
        if ("why" in got) {
          give();
          set(comp, (s) => ({ ...s, sending: false, note: got.why }));
          return false;
        }
        try {
          await quaWithAttachments(at.client, at.aria, text, got.ids);
        } catch (err) {
          set(spentAtom, key);
          throw err;
        }
        set(clearAttachmentsAtom, key);
      } else await at.client.peek(at.aria).qua(text);
      set(comp, (s) => ({ ...s, sending: false }));
      dropUnsent(key);
      return true;
    });
  } catch (err) {
    give();
    set(comp, (s) => ({ ...s, sending: false, note: "Not sent: " + reason(err) }));
    return false;
  }
});

export const interruptAtom = atom(null, async (get, set, queue: "keep" | "clear") => {
  const at = get(attendedAtom);
  if (!at) return;
  const comp = composerAtom(keyOf(at.store, at.aria));
  set(cancelSpeechAtom, (n) => n + 1);
  try {
    await at.client.peek(at.aria).interrupt({ queue });
  } catch (err) {
    set(comp, (s) => ({ ...s, note: "Not stopped: " + reason(err) }));
  }
});

export interface ForkRequest {
  readonly turn: number;
  readonly text?: string;
  readonly aria?: string;
  readonly stay?: boolean;
}

export type Done = { readonly ok: true; readonly done: string } | { readonly ok: false; readonly why: string };

function land(go: () => void): void {
  const root = document.documentElement;
  root.dataset.vt = "fork";
  transition(() => flushSync(go));
  setTimeout(() => delete root.dataset.vt, 600);
}

export const forkAtom = atom(null, async (get, set, req: number | ForkRequest): Promise<Done> => {
  const at = get(attendedAtom);
  if (!at) return { ok: false, why: "Fork: no aria is open." };
  const { turn, text, aria = at.aria, stay = false } = typeof req === "number" ? { turn: req, text: undefined, aria: undefined, stay: false } : req;
  const comp = composerAtom(keyOf(at.store, at.aria));
  if (get(comp).forking) return { ok: false, why: "Fork: one is already running." };
  set(comp, (s) => ({ ...s, forking: true, note: "" }));
  const span = beginAction("fork", { "figaro.aria": aria });
  let alternative = "";
  let note = "";
  const keeps = takesIds(at.client);
  try {
    if (turn) alternative = (await at.client.forkAt(aria, turn, keeps ? undefined : text)).id;
    else {
      alternative = (await at.client.tailFork(aria)).alternative;
      if (text && !keeps) {
        await at.client.peek(alternative).qua(text).catch((err: unknown) => {
          span.end(err);
          note = "Forked, but the first message was not sent: " + reason(err);
        });
      }
    }
  } catch (err) {
    if (err instanceof ForkedButUnsent) {
      alternative = err.fork.alternative;
      note = "Forked, but the first message was not sent: " + reason(err.cause);
      span.end(err.cause);
    } else {
      span.end(err);
      const why = "Not forked: " + reason(err);
      set(comp, (s) => ({ ...s, forking: false, note: why }));
      return { ok: false, why };
    }
  }
  span.end();
  set(comp, (s) => ({ ...s, forking: false }));
  if (note && text) set(draftAtom(keyOf(at.store, alternative)), text);
  if (text && keeps) set(postAtom, { client: at.client, store: at.store, aria: alternative }, text);
  set(chatMadeAtom, { store: at.store, id: alternative, from: aria, name: get(ariaFactsAtom(at.client, aria)).mantra });
  void set(rosterActionAtom, "refresh");
  if (!stay) {
    land(() => set(goAtom, { store: at.store, aria: alternative }));
    if (note) set(composerAtom(keyOf(at.store, alternative)), (s) => ({ ...s, note }));
  } else if (note) set(comp, (s) => ({ ...s, note }));
  return { ok: true, done: "Forked into " + shortId(alternative) + "." };
});
