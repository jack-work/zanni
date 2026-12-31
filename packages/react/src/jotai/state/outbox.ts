import { atom } from "jotai";
import { RpcError } from "figaro-forms";
import { ariaMethod, type AriaClient } from "figaro-forms/aria";
import { AttachError, attachUrlOf, uploadFile } from "../lib/attach";
import { ID_LIFE_MS, RESEND_MS, forget, keep, keptBefore, messageId, standsInChat, type Kept } from "../lib/outbox";
import { TailClient } from "../lib/tail-client";
import { traced } from "../telemetry/trace";
import { attachmentsAtom, type Attachment } from "./attach";
import { bootAtom } from "./boot";
import { composerNoteAtom, draftAtom, keyOf } from "./composer";
import { attendedAtom, clientAtom, storeNameAtom } from "./route";

const QUIET_MS = 1500;
const TIMED_OUT_PAUSE_MS = 3000;
const ID_REFUSED = /may not carry id\b/;
const STOPPING = /daemon is stopping/;

export type Stand = "going" | "waiting" | "unsent";

export interface Unsent extends Kept {
  readonly stand: Stand;
  readonly late: boolean;
  readonly tapped?: number;
}

interface Chat {
  readonly client: AriaClient;
  readonly store: string;
  readonly aria: string;
}

const filesAtom = atom(() => new Map<string, readonly Attachment[]>());
const busy = new Set<string>();
const takers = new WeakSet<AriaClient>();
const refusers = new WeakSet<AriaClient>();

export function takesIds(client: AriaClient): boolean {
  if (refusers.has(client)) return false;
  if (client.hello?.capabilities?.includes("qua.id")) takers.add(client);
  else if (client.state === "open") takers.delete(client);
  return takers.has(client);
}

const changedAtom = atom<readonly Unsent[] | undefined>(undefined);
const allAtom = atom((get): readonly Unsent[] => get(changedAtom) ?? keptBefore().map((k) => ({ ...k, stand: "unsent", late: true })));
const boxAtom = atom(
  (get) => get(allAtom),
  (get, set, change: (all: readonly Unsent[]) => readonly Unsent[]) => set(changedAtom, change(get(allAtom))),
);

const goingOf = (all: readonly Unsent[], { store, aria }: Chat): Unsent[] => all.filter((m) => m.store === store && m.aria === aria && m.stand !== "unsent");
const idsOf = (all: readonly Unsent[]): ReadonlySet<string> => new Set(all.map((m) => m.id));

export const unsentHereAtom = atom((get) => {
  const at = get(attendedAtom);
  return at ? get(boxAtom).filter((m) => m.store === at.store && m.aria === at.aria && m.late) : [];
});

export const unsentChatsAtom = atom((get): ReadonlySet<string> => {
  const store = get(storeNameAtom);
  return new Set(get(boxAtom).filter((m) => m.store === store && m.stand === "unsent").map((m) => m.aria));
});

const markAtom = atom(null, (_get, set, ids: ReadonlySet<string>, to: Partial<Unsent>) => {
  set(boxAtom, (all) => all.map((m) => (ids.has(m.id) ? { ...m, ...to } : m)));
});

export const dropUnsentAtom = atom(null, (get, set, id: string) => {
  forget(id);
  get(filesAtom).delete(id);
  set(boxAtom, (all) => all.filter((m) => m.id !== id));
});

export const postAtom = atom(null, (get, set, chat: Chat, text: string, held: readonly Attachment[] = []) => {
  const now = Date.now();
  const message: Kept = { id: messageId(), store: chat.store, aria: chat.aria, text, born: now, pressed: now, files: held.length };
  keep(message);
  if (held.length) get(filesAtom).set(message.id, held);
  const behind = goingOf(get(boxAtom), chat).length > 0;
  set(boxAtom, (all) => [...all, { ...message, stand: "going", late: behind }]);
  setTimeout(() => set(markAtom, new Set([message.id]), { late: true }), QUIET_MS);
  get(bootAtom).line?.dialNow();
  void set(sendWaitingAtom, chat);
});

const giveBackAtom = atom(null, (get, set, m: Kept, why: string) => {
  const key = keyOf(m.store, m.aria);
  const held = get(filesAtom).get(m.id);
  set(dropUnsentAtom, m.id);
  set(draftAtom(key), (now) => (now === "" ? m.text : m.text + "\n\n" + now));
  if (held) set(attachmentsAtom(key), (all) => [...held.map((a) => ({ ...a, at: 0 })), ...all]);
  set(composerNoteAtom, { key, note: why });
});

type Outcome = { readonly taken: true } | { readonly unknown: true } | { readonly refused: string };

const attemptAtom = atom(null, async (get, _set, client: AriaClient, m: Kept, again: boolean): Promise<Outcome> => {
  let sentPlain = false;
  try {
    const held = get(filesAtom).get(m.id) ?? [];
    const base = attachUrlOf(get(bootAtom).attachUrl ?? "attach");
    const attachments: string[] = [];
    for (const a of held) attachments.push(again || !a.id ? (await uploadFile(base, a.file)).id : a.id);
    const message = { figaro_id: m.aria, text: m.text, ...(attachments.length ? { attachments } : {}) };
    if (client instanceof TailClient) client.sending(m.aria);
    await traced("send", { "figaro.aria": m.aria }, () =>
      client.connection.call(ariaMethod.qua, { ...message, id: m.id }).catch((err: unknown) => {
        if (!(err instanceof RpcError) || !ID_REFUSED.test(err.message)) throw err;
        refusers.add(client);
        sentPlain = true;
        return client.connection.call(ariaMethod.qua, message);
      }),
    );
    return { taken: true };
  } catch (err) {
    const why = err instanceof Error && err.message ? err.message : "network";
    const refused = (err instanceof RpcError && !STOPPING.test(why)) || (err instanceof AttachError && err.status !== 0);
    return refused || sentPlain ? { refused: why } : { unknown: true };
  }
});

const lookAgainAtom = atom(null, (_get, set, chat: Chat): Promise<void> => set(sendWaitingAtom, chat));

export const sendWaitingAtom = atom(null, async (get, set, chat: Chat): Promise<void> => {
  const { client } = chat;
  const key = keyOf(chat.store, chat.aria);
  if (busy.has(key)) return;
  busy.add(key);
  try {
    for (;;) {
      const mine = goingOf(get(boxAtom), chat);
      const first = mine[0];
      if (!first) return;
      const all = idsOf(mine);
      const left = first.pressed + RESEND_MS - Date.now();
      if (left <= 0 || (client.state === "open" && !takesIds(client))) {
        set(markAtom, all, { stand: "unsent", late: true });
        return;
      }
      if (client.state !== "open") {
        set(markAtom, all, { stand: "waiting", late: true });
        setTimeout(() => void set(lookAgainAtom, chat), left + 50);
        return;
      }
      set(markAtom, new Set([first.id]), { stand: "going" });
      const outcome = await set(attemptAtom, client, first, first.late);
      if ("taken" in outcome) set(dropUnsentAtom, first.id);
      else if (!get(boxAtom).some((m) => m.id === first.id)) continue;
      else if ("refused" in outcome) {
        set(giveBackAtom, first, "Not sent: " + outcome.refused);
        set(markAtom, idsOf(goingOf(get(boxAtom), chat)), { stand: "unsent", late: true });
        return;
      } else {
        set(markAtom, idsOf(goingOf(get(boxAtom), chat)), { stand: "waiting", late: true });
        if (client.state === "open") await new Promise((done) => setTimeout(done, TIMED_OUT_PAUSE_MS));
      }
    }
  } finally {
    busy.delete(key);
  }
});

export const settledElsewhereAtom = atom(null, (get, set, id: string) => {
  if (get(boxAtom).some((m) => m.id === id)) set(dropUnsentAtom, id);
});

export const sendUnsentAtom = atom(null, async (get, set, id: string): Promise<void> => {
  const m = get(boxAtom).find((x) => x.id === id && x.stand === "unsent");
  const client = m && get(bootAtom).stores[m.store];
  if (!m || !client) return;
  const key = keyOf(m.store, m.aria);
  const say = (note: string) => set(composerNoteAtom, { key, note });
  const only = new Set([id]);
  if (client.state !== "open") {
    get(bootAtom).line?.dialNow();
    return set(markAtom, only, { tapped: Date.now() });
  }
  set(markAtom, only, { tapped: 0 });
  const spent = Date.now() - m.born > ID_LIFE_MS;
  const filesGone = m.files > 0 && !get(filesAtom).has(id);
  if (spent || filesGone || !takesIds(client)) {
    set(markAtom, only, { stand: "going" });
    try {
      if (await standsInChat(client, m)) {
        set(dropUnsentAtom, id);
        return say("It had arrived: it stands in the chat.");
      }
    } catch (err) {
      set(markAtom, only, { stand: "unsent" });
      return say("Not sent: " + (err instanceof Error ? err.message : "network"));
    }
    if (filesGone) return set(giveBackAtom, m, "Not sent: its files went with the closed page. Attach them again.");
    if (!takesIds(client)) return set(giveBackAtom, m, "Not sent: it is not in the chat. Send it again.");
  }
  const now = Date.now();
  const next: Unsent = { ...m, ...(spent ? { id: messageId(), born: now } : {}), pressed: now, stand: "waiting" };
  const held = get(filesAtom).get(id);
  if (next.id !== id) {
    forget(id);
    get(filesAtom).delete(id);
    if (held) get(filesAtom).set(next.id, held);
  }
  keep(next);
  set(boxAtom, (all) => all.map((x) => (x.id === id ? next : x)));
  void set(sendWaitingAtom, { client, store: m.store, aria: m.aria });
});

export const lineBackForAllAtom = atom(null, async (get, set) => {
  const client = get(clientAtom);
  const store = get(storeNameAtom);
  if (!client) return;
  takesIds(client);
  for (const m of get(boxAtom).filter((x) => x.store === store && x.tapped)) {
    if (Date.now() - m.tapped! < RESEND_MS) await set(sendUnsentAtom, m.id);
    else set(markAtom, new Set([m.id]), { tapped: 0 });
  }
  for (const aria of new Set(get(boxAtom).filter((m) => m.store === store && m.stand !== "unsent").map((m) => m.aria))) void set(sendWaitingAtom, { client, store, aria });
});
