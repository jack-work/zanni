import { atom } from "jotai";
import type { AriaClient } from "figaro-forms/aria";
import { boundFormAtom, treeAtom } from "figaro-forms/aria/jotai";
import { connectionLinkAtom, type Link } from "zanni-react/jotai/state/link";
import { boardHash, parseBoardRoute, type BoardRoute } from "./board";
import { ANSWERS_FORM, type Local } from "./answers";
import { parseTreeRoute } from "./tree-route";
import {
  canonFor,
  completeOf,
  readsOf,
  standingOf,
  viewOf,
  type OrderView,
  type Read,
  type Standing,
} from "./derive";
import { orderHash, parseOrderRoute, type OrderRoute } from "./queue";

export const orderClientAtom = atom<AriaClient | null>(null);

export interface Frame {
  readonly base: string;
  readonly chatOf: (aria: string) => string;
  readonly back: () => string;
}

export const frameAtom = atom<Frame | undefined>(undefined);

export const orderHomeAtom = atom("");

export const mapHrefAtom = atom("");

export const answerUrlAtom = atom("");

export const placeUrlAtom = atom("");

export const moveUrlAtom = atom("");

export const personAtom = atom("gluck");

export const hashAtom = atom(typeof window === "undefined" ? "" : window.location.hash);
hashAtom.onMount = (set) => {
  const read = () => set(window.location.hash);
  read();
  window.addEventListener("hashchange", read);
  return () => window.removeEventListener("hashchange", read);
};

const NO_ROUTE: OrderRoute = { central: undefined, node: undefined, entry: undefined };

export const orderRouteAtom = atom<OrderRoute>((get) => {
  const hash = get(hashAtom);
  return parseBoardRoute(hash) || parseTreeRoute(hash) ? NO_ROUTE : parseOrderRoute(hash);
});

export const treeRouteAtom = atom((get) => parseTreeRoute(get(hashAtom)));

export const boardRouteAtom = atom<BoardRoute | undefined>((get) => parseBoardRoute(get(hashAtom)));

export const openAskAtom = atom(null, (_get, set, id: string | undefined) => {
  window.history.replaceState(null, "", boardHash(id));
  set(hashAtom, window.location.hash);
});

const askedAtom = atom((get) => get(orderRouteAtom).central);

export const openAtom = atom(null, (get, set, to: { node?: string; entry?: string }) => {
  const central = get(orderRouteAtom).central ?? get(viewAtom).central;
  window.location.hash = central ? orderHash(central, to.node, to.entry) : boardHash();
  set(hashAtom, window.location.hash);
});

export const treeStateAtom = atom((get) => {
  const client = get(orderClientAtom);
  return client ? get(treeAtom(client)) : null;
});

export const linkAtom = atom<Link>((get) => {
  const client = get(orderClientAtom);
  return client ? get(connectionLinkAtom(client)) : "detached";
});

export const answersFormAtom = atom((get) => {
  const client = get(orderClientAtom);
  return client ? get(boundFormAtom(client, ANSWERS_FORM)) : null;
});

export const localAnswersAtom = atom<ReadonlyMap<string, Local>>(new Map());

export const canonAtom = atom((get) => canonFor(get(treeStateAtom)));

export const knownIdsAtom = atom<string[]>((get) => {
  const tree = get(treeStateAtom);
  return tree
    ? [...tree.nodes.values()].flatMap((n) => (n.target ? [n.id, n.target] : [n.id]))
    : [];
});

export const readsAtom = atom<Read[]>((get) => {
  const client = get(orderClientAtom);
  const tree = get(treeStateAtom);
  if (!client || !tree) return [];
  return readsOf({
    tree,
    canon: get(canonAtom),
    asked: get(askedAtom),
    formOf: (id) => get(boundFormAtom(client, id)),
  });
});

export const viewAtom = atom<OrderView>((get) => {
  const client = get(orderClientAtom);
  const tree = get(treeStateAtom);
  if (!client || !tree) return { kind: "none", central: undefined };
  return viewOf({ tree, canon: get(canonAtom), reads: get(readsAtom), asked: get(askedAtom) });
});

export interface Page {
  readonly view: OrderView;
  readonly reads: readonly Read[];
  readonly complete: boolean;
  readonly standing: Standing;
}

export const pageAtom = atom<Page>((get) => {
  const client = get(orderClientAtom);
  const tree = get(treeStateAtom);
  const view = get(viewAtom);
  const reads = get(readsAtom);
  if (!client || !tree) return { view, reads, complete: false, standing: "stale" };
  const complete = completeOf(view, reads);
  const forms = reads.filter((r) => r.role || r.queue).map((r) => r.form);
  return {
    view,
    reads,
    complete,
    standing: standingOf({ live: get(linkAtom) === "live", complete, tree: tree.freshness, forms }),
  };
});
