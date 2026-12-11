import { atom } from "jotai";
import type { Read } from "./derive";
import { orderHash } from "./queue";
import { boundFormAtom } from "figaro-forms/aria/jotai";
import {
  ROOTS_CAP,
  forestOf,
  isFormId,
  lookOf,
  rootRowsOf,
  topOf,
  type FormLook,
  type Forest,
} from "./issue-tree";
import { issuesHash, parseIssuesRoute, rootsFormsOf } from "./issues-route";
import { hashAtom, orderClientAtom, readsAtom, viewAtom } from "./state";

export const issuesRouteAtom = atom((get) => parseIssuesRoute(get(hashAtom)));

export const askedRootsAtom = atom(() =>
  rootsFormsOf(typeof window === "undefined" ? "" : window.location.search),
);

export const openIssueAtom = atom(null, (_get, set, node: string | undefined) => {
  window.location.hash = issuesHash(node);
  set(hashAtom, window.location.hash);
});

export const settleIssueAtom = atom(null, (_get, set, node: string | undefined) => {
  window.history.replaceState(null, "", window.location.search + issuesHash(node));
  set(hashAtom, window.location.hash);
});

export interface RootsRead {
  readonly form: string;
  readonly look: FormLook["look"];
}

export interface IssuesRead {
  readonly forest: Forest;
  readonly roots: readonly RootsRead[];
  readonly unread: number;
  readonly malformed: readonly string[];
}

const NONE: IssuesRead = {
  forest: { roots: [], byKey: new Map(), problems: [], unfunded: 0 },
  roots: [],
  unread: 0,
  malformed: [],
};

interface QueueRoots {
  readonly forms: string[];
  readonly malformed: string[];
}

function queueRootsOf(reads: readonly Read[]): QueueRoots {
  const forms: string[] = [];
  const malformed: string[] = [];
  for (const r of reads) {
    if (!r.queue) continue;
    const named = r.form.root.issue_roots;
    if (named === undefined) continue;
    const list = Array.isArray(named) ? named : [named];
    const good = list.filter(isFormId);
    forms.push(...good);
    if (good.length < list.length) malformed.push(r.queue.name || r.queue.id);
  }
  return { forms, malformed };
}

export const queueLinkAtom = atom((get) => {
  const central = get(viewAtom).central;
  const reads = get(readsAtom);
  return (queue: string, entry: string): string => {
    const root = reads.find((r) => r.queue?.id === queue)?.queue?.root;
    return orderHash(central ?? (root || queue), queue, entry || undefined);
  };
});

export const issuesAtom = atom<IssuesRead>((get) => {
  const client = get(orderClientAtom);
  const route = get(issuesRouteAtom);
  if (!client || !route) return NONE;
  const named = queueRootsOf(get(readsAtom));
  const every = [...new Set([...get(askedRootsAtom), ...named.forms])];
  const rootForms = every.slice(0, ROOTS_CAP);
  const look = (form: string): FormLook => lookOf(get(boundFormAtom(client, form)));
  const reads = rootForms.map((form) => ({ form, look: look(form) }));
  const rows = reads.flatMap((r) => (r.look.look === "ready" ? rootRowsOf(r.look.root) : []));
  const extra = route.node?.startsWith("@") ? [topOf(route.node, look)] : [];
  return {
    forest: forestOf({ rows, extra, look }),
    roots: reads.map((r) => ({ form: r.form, look: r.look.look })),
    unread: every.length - rootForms.length,
    malformed: named.malformed,
  };
});
