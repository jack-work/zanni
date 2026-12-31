import { atom } from "jotai";
import type { RecentRow } from "figaro-forms/aria";
import { recentStateAtom } from "./pit";
import { storeNameAtom } from "./route";

interface MadeChat {
  readonly store: string;
  readonly row: RecentRow;
}

const madeAtom = atom<readonly MadeChat[]>([]);

export const ownChatsAtom = atom((get): readonly RecentRow[] => {
  const store = get(storeNameAtom);
  return get(madeAtom).filter((m) => m.store === store).map((m) => m.row);
});

export const chatMadeAtom = atom(null, (get, set, made: { store: string; id: string; from?: string; text?: string }) => {
  const title = made.from ? (get(recentStateAtom)?.rows.find((r) => r.id === made.from)?.title ?? "Fork") : made.text || "New chat";
  const row: RecentRow = { name: "", id: made.id, handle: undefined, title, state: "idle", cwd: undefined, activeAt: Date.now() };
  set(madeAtom, (all) => [{ store: made.store, row }, ...all]);
});

export const chatsListedAtom = atom(null, (get, set, listed: readonly RecentRow[]) => {
  const store = get(storeNameAtom);
  const ids = new Set(listed.map((r) => r.id));
  if (get(madeAtom).some((m) => m.store === store && ids.has(m.row.id))) set(madeAtom, (all) => all.filter((m) => m.store !== store || !ids.has(m.row.id)));
});
