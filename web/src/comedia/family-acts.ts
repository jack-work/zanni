import {
  applyRoot,
  isObject,
  setAt,
  tryMerge,
  type Json,
  type JsonObject,
  type Patch,
} from "figaro-forms";
import { renderSite } from "../../../bin/tree-site.mjs";
import { familyDoc } from "./family";

export type KinAct = "partner" | "child" | "parent" | "tie";

export interface Union {
  readonly id: string;
  readonly partners: readonly string[];
  readonly children: readonly string[];
}

export interface KinAsk {
  readonly act: KinAct;
  readonly person: string;
  readonly name?: string;
  readonly other?: string;
  readonly union?: string;
}

export type KinChange =
  { readonly patch: Patch; readonly person: string } | { readonly why: string };

const obj = (v: unknown): JsonObject => (isObject(v as Json) ? (v as JsonObject) : {});

export function unionsIn(root: JsonObject): readonly Union[] {
  return familyDoc(root).unions;
}

export const wedIn = (root: JsonObject, person: string): readonly Union[] =>
  unionsIn(root).filter((u) => u.partners.includes(person));

export const bornIn = (root: JsonObject, person: string): Union | undefined =>
  unionsIn(root).find((u) => u.children.includes(person));

function isAbove(root: JsonObject, high: string, low: string): boolean {
  const seen = new Set([low]);
  for (const one of seen) for (const p of bornIn(root, one)?.partners ?? []) seen.add(p);
  return high !== low && seen.has(high);
}

const nextOrder = (map: unknown): number =>
  Object.values(obj(map)).reduce<number>((most, v) => {
    const { order } = obj(v);
    return typeof order === "number" ? Math.max(most, order + 1) : most;
  }, Object.keys(obj(map)).length);

type Write = readonly [readonly string[], Json];

function patchOf(root: JsonObject, writes: readonly Write[]): Patch | undefined {
  let at = root;
  let all: Patch | undefined;
  for (const [path, value] of writes) {
    const one = setAt(at, path, value);
    all = all ? tryMerge(all, one) : one;
    if (!all) return undefined;
    at = applyRoot(one, at);
  }
  return all;
}

const tied = (ids: readonly string[]): JsonObject =>
  Object.fromEntries(ids.map((id, order) => [id, { order }]));

export function newKinId(letter: "p" | "u"): string {
  const four = crypto.getRandomValues(new Uint8Array(4));
  return letter + [...four].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function canBeDrawn(root: JsonObject): boolean {
  try {
    renderSite(familyDoc(root), { asOf: new Date().getFullYear(), livingDetail: true });
    return true;
  } catch {
    return false;
  }
}

function into(
  root: JsonObject,
  union: string,
  side: "partners" | "children",
  id: string,
): Write | undefined {
  const was = obj(obj(root.unions)[union])[side];
  if (Array.isArray(was)) return undefined;
  return [["unions", union, side, id], { order: nextOrder(was) }];
}

export function kinChange(root: JsonObject, ask: KinAsk, makeId = newKinId): KinChange {
  const { act, person } = ask;
  const people = obj(root.people);
  const unions = obj(root.unions);
  if (!Object.hasOwn(people, person)) return { why: "This person is not in the tree any more." };
  const name = ask.name?.trim().normalize("NFC") ?? "";
  if (act !== "tie" && !name) return { why: "Write a name first." };
  if (ask.union !== undefined && !Object.hasOwn(unions, ask.union)) {
    return { why: "This family was changed meanwhile. Choose again." };
  }
  const other = act === "tie" ? ask.other : makeId("p");
  if (!other) return { why: "Choose the other one first." };
  if (act === "tie") {
    if (!Object.hasOwn(people, other)) return { why: "The other one is not in the tree any more." };
    if (other === person) return { why: "Nobody is a couple alone." };
    if (wedIn(root, person).some((u) => u.partners.includes(other))) {
      return { why: "These two are a couple already." };
    }
    if (isAbove(root, person, other) || isAbove(root, other, person)) {
      return { why: "One of them descends from the other." };
    }
  }
  const writes: Write[] = [];
  if (act !== "tie") writes.push([["people", other], { name, order: nextOrder(people) }]);
  const start = (partners: readonly string[], children: readonly string[]): Write => [
    ["unions", makeId("u")],
    { order: nextOrder(unions), partners: tied(partners), children: tied(children) },
  ];
  if (act === "child") {
    const write = ask.union ? into(root, ask.union, "children", other) : start([person], [other]);
    if (!write) return { why: "This family is written in an older way and can not be changed." };
    writes.push(write);
  } else if (act === "parent") {
    const from = bornIn(root, person);
    if (from && from.partners.length > 1) return { why: "Both parents are in the tree already." };
    const write = from ? into(root, from.id, "partners", other) : start([other], [person]);
    if (!write) return { why: "This family is written in an older way and can not be changed." };
    writes.push(write);
  } else {
    const joined = wedIn(root, person).find((u) => u.id === ask.union);
    if (ask.union && joined?.partners.length !== 1) {
      return { why: "These children have two parents already." };
    }
    const write = ask.union
      ? into(root, ask.union, "partners", other)
      : start([person, other], []);
    if (!write) return { why: "This family is written in an older way and can not be changed." };
    writes.push(write);
  }
  const patch = patchOf(root, writes);
  if (!patch || !canBeDrawn(applyRoot(patch, root))) {
    return { why: "The tree could not be drawn with this, so it is not saved." };
  }
  return { patch, person: other };
}
