import { atom } from "jotai";
import type { Read } from "./derive";
import { orderHash } from "./queue";
import { boundFormAtom } from "figaro-forms/aria/jotai";
import { forestOf, lookOf, rootRowsOf, topOf, type FormLook, type Forest } from "./issue-tree";
import { issuesHash, parseIssuesRoute, rootsFormsOf } from "./issues-route";
import { hashAtom, orderClientAtom, readsAtom, viewAtom } from "./state";

export const issuesRouteAtom = atom((get) => parseIssuesRoute(get(hashAtom)));

export const askedRootsAtom = atom(() => rootsFormsOf(typeof window === "undefined" ? "" : window.location.search));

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
}

const NONE: IssuesRead = { forest: { roots: [], byKey: new Map(), problems: [], unfunded: 0 }, roots: [] };

const formRef = (v: unknown): v is string => typeof v === "string" && v.startsWith("@");

function queueRootsOf(reads: readonly Read[]): string[] {
  return reads.flatMap((r) => {
    const named = r.queue ? r.form.root.issue_roots : undefined;
    if (formRef(named)) return [named];
    return Array.isArray(named) ? named.filter(formRef) : [];
  });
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
  const rootForms = [...new Set([...get(askedRootsAtom), ...queueRootsOf(get(readsAtom))])];
  const look = (form: string): FormLook => lookOf(get(boundFormAtom(client, form)));
  const reads = rootForms.map((form) => ({ form, look: look(form) }));
  const rows = reads.flatMap((r) => (r.look.look === "ready" ? rootRowsOf(r.look.root) : []));
  const extra = route.node?.startsWith("@") ? [topOf(route.node, look)] : [];
  return { forest: forestOf({ rows, extra, look }), roots: reads.map((r) => ({ form: r.form, look: r.look.look })) };
});
