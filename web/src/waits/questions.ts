import { atom } from "jotai";
import type { TreeState } from "figaro-forms/aria";
import { boundFormAtom, treeAtom } from "figaro-forms/aria/jotai";
import { bootAtom, clientAtom } from "zanni-react/jotai";
import { formId } from "../order/charter";
import { rolesOf } from "../order/roles";

type Obj = Readonly<Record<string, unknown>>;

export interface Waiting {
  readonly id: string;
  readonly form: string;
  readonly title: string;
  readonly who: string;
  readonly at: number;
  readonly figaro?: string;
  readonly role?: string;
  readonly about?: string;
  readonly broken: readonly string[];
}

const ISSUE = /^(@[0-9a-f]{8,32})#([0-9a-f]{12})$/;
const obj = (v: unknown): Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {};
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

function waitingOf(v: unknown): Waiting | undefined {
  const q = obj(v);
  const [, form, id] = ISSUE.exec(str(q.issue)) ?? [];
  if (!form || !id) return undefined;
  const asker = obj(q.asker);
  const figaro = str(asker.figaro);
  const role = str(asker.role);
  const about = str(q.about);
  return {
    id,
    form,
    title: str(q.title),
    who: str(asker.name),
    at: Date.parse(str(q.at)) || 0,
    broken: list(q.broken),
    ...(figaro && { figaro }),
    ...(role && { role }),
    ...(about && { about }),
  };
}

export function questionsIn(root: Obj): Waiting[] {
  const all = Object.values(obj(obj(root.august_waits).questions)).map(waitingOf);
  return all.filter((q) => q !== undefined).sort((a, b) => b.at - a.at);
}

export const waitsForm = (tree: TreeState, person: string): string => {
  const row = rolesOf(tree).find((r) => r.name === "august waits " + person);
  return row ? formId(row.id) : "";
};

const listedAtom = atom((get): readonly Waiting[] | undefined => {
  const client = get(clientAtom);
  const person = get(bootAtom).waits?.person;
  const form = client && person ? waitsForm(get(treeAtom(client)), person) : "";
  if (!client || !form) return undefined;
  const got = get(boundFormAtom(client, form));
  return got.ready || got.root.august_waits ? questionsIn(got.root) : undefined;
});

export const listReadAtom = atom((get) => {
  const client = get(clientAtom);
  const person = get(bootAtom).waits?.person;
  if (!client || !person) return false;
  const tree = get(treeAtom(client));
  const form = waitsForm(tree, person);
  if (!form) return tree.ready;
  const got = get(boundFormAtom(client, form));
  return got.ready || got.phase === "failed" || got.phase === "gone";
});

const answeredBase = atom<ReadonlySet<string>>(new Set<string>());

export const answeredAtom = atom(
  (get) => get(answeredBase),
  (_get, set, id: string) => set(answeredBase, (was) => new Set([...was, id])),
);

export const goneFromListAtom = atom(null, (get, set) => {
  const listed = get(listedAtom);
  const was = get(answeredBase);
  const still = [...was].filter((id) => listed?.some((q) => q.id === id));
  if (listed && still.length < was.size) set(answeredBase, new Set(still));
});

export const waitingAtom = atom((get) => {
  const answered = get(answeredBase);
  return get(listedAtom)?.filter((q) => !answered.has(q.id));
});

export const openQuestionAtom = atom<Waiting | undefined>(undefined);
