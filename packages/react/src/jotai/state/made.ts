import { atom } from "jotai";
import type { RecentRow } from "figaro-forms/aria";
import { shortId } from "../../index";
import { recentStateAtom, treeStateAtom } from "./pit";
import { storeNameAtom } from "./route";

interface MadeChat {
  readonly store: string;
  readonly row: RecentRow;
  readonly from?: string;
}

const madeAtom = atom<readonly MadeChat[]>([]);
const none: readonly RecentRow[] = [];
const forkedAtom = atom<ReadonlySet<string>>(new Set<string>());

export const forksAtom = atom((get): ReadonlySet<string> => {
  const known = [...(get(treeStateAtom)?.nodes.values() ?? [])].filter((n) => n.parent).map((n) => n.id);
  return new Set([...known, ...get(forkedAtom)]);
});

export const ownChatsAtom = atom((get): readonly RecentRow[] => {
  const store = get(storeNameAtom);
  const mine = get(madeAtom).filter((m) => m.store === store);
  if (mine.length === 0) return none;
  const names = new Map((get(recentStateAtom)?.rows ?? []).map((r) => [r.id, r.title]));
  const nameOf = (m: MadeChat): string => (m.from && names.get(m.from)) || m.row.title;
  return mine.map((m) => ({ ...m.row, title: nameOf(m) }));
});

export const chatMadeAtom = atom(null, (_get, set, made: { store: string; id: string; from?: string; name?: string }) => {
  const row: RecentRow = { name: "", id: made.id, handle: undefined, title: made.name || (made.from ? shortId(made.from) : "New chat"), state: "idle", cwd: undefined, activeAt: Date.now() };
  set(madeAtom, (all) => [{ store: made.store, row, ...(made.from ? { from: made.from } : {}) }, ...all]);
  if (made.from) set(forkedAtom, (all) => new Set([...all, made.id]));
});

export const chatsListedAtom = atom(null, (get, set, listed: readonly RecentRow[]) => {
  const store = get(storeNameAtom);
  const ids = new Set(listed.map((r) => r.id));
  if (get(madeAtom).some((m) => m.store === store && ids.has(m.row.id))) set(madeAtom, (all) => all.filter((m) => m.store !== store || !ids.has(m.row.id)));
});
