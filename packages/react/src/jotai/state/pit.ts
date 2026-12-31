import { shortId } from "../../index";
import { atom, type PrimitiveAtom } from "jotai";
import { ariaFactsAtom, boundFormAtom, queueAtom, recentAtom, treeAtom } from "figaro-forms/aria/jotai";
import { troupeFormID, type AriaFacts } from "figaro-forms/aria";
import type { TopologyForms } from "../lib/topology";
import { FORKED_FROM_KEY, valueAt, type PitView } from "../lib/pit-rows";
import { MODELS_FORM } from "../lib/models";
import { attendedAtom, clientAtom } from "./route";
import type { PitSnap } from "../../pit";

export const pitViewAtom = atom<PitView>("list");
const forkAtDrafts = new Map<string, PrimitiveAtom<string>>();

export function forkAtDraftAtom(key: string): PrimitiveAtom<string> {
  let a = forkAtDrafts.get(key);
  if (!a) {
    a = atom("");
    forkAtDrafts.set(key, a);
  }
  return a;
}

export const pitSnapAtom = atom<PitSnap>("closed");

export const openPitViewAtom = atom(null, (get, set, view: PitView) => {
  set(pitViewAtom, view);
  if (get(pitSnapAtom) === "closed") set(pitSnapAtom, "full");
});

export const chatMenuAtom = atom(false);

export const pitSearchingAtom = atom(false);

export const treeTakesFocusAtom = atom(true);

export const boundStateAtom = atom((get) => {
  const at = get(attendedAtom);
  return at ? get(boundFormAtom(at.client, at.aria)) : undefined;
});

export const queueStateAtom = atom((get) => {
  const at = get(attendedAtom);
  return at ? get(queueAtom(at.client, at.aria)) : undefined;
});

export const treeStateAtom = atom((get) => {
  const client = get(clientAtom);
  return client ? get(treeAtom(client)) : undefined;
});

export const modelsStateAtom = atom((get) => {
  const client = get(clientAtom);
  return client ? get(boundFormAtom(client, MODELS_FORM)) : undefined;
});

export const recentStateAtom = atom((get) => {
  const client = get(clientAtom);
  return client ? get(recentAtom(client)) : undefined;
});

export const topologyFormsAtom = atom((get): TopologyForms => {
  const client = get(clientAtom);
  const tree = get(treeStateAtom);
  const arias: Record<string, unknown> = {};
  if (!client || !tree) return { troupe: undefined, arias };
  for (const d of tree.daemons) arias[d.id] = get(boundFormAtom(client, d.form)).root;
  return { troupe: get(boundFormAtom(client, troupeFormID)).root, arias };
});

export const attendedFactsAtom = atom((get) => {
  const at = get(attendedAtom);
  return at ? get(ariaFactsAtom(at.client, at.aria)) : undefined;
});

export const forkOfAtom = atom((get) => {
  const id = valueAt(get(boundStateAtom)?.root, FORKED_FROM_KEY);
  if (!id) return undefined;
  const handle = get(treeStateAtom)?.nodes.get(id)?.handle;
  return { id, name: handle || shortId(id) };
});
