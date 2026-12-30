import {
  applyRoot,
  deleteAt,
  getAt,
  isObject,
  setAt,
  tryMerge,
  type Json,
  type JsonObject,
  type Patch,
} from "figaro-forms";
import {
  familyDoc,
  faultsIn,
  holesIn,
  inCircle,
  linksOf,
  NAMELESS,
  type Union,
} from "./family-doc";

export type { Union } from "./family-doc";

export type KinAct =
  | "partner"
  | "child"
  | "parent"
  | "tie"
  | "born"
  | "unborn"
  | "untie"
  | "remove"
  | "mend"
  | "clear";

export interface KinAsk {
  readonly act: KinAct;
  readonly person: string;
  readonly name?: string;
  readonly other?: string;
  readonly union?: string;
  readonly leaver?: string;
  readonly sure?: boolean;
}

export type KinChange =
  | { readonly patch: Patch; readonly person: string }
  | { readonly why: string; readonly sure?: true };

export const obj = (v: unknown): JsonObject => (isObject(v as Json) ? (v as JsonObject) : {});

export function unionsIn(root: JsonObject): readonly Union[] {
  return familyDoc(root).unions;
}

export const wedIn = (root: JsonObject, person: string): readonly Union[] =>
  unionsIn(root).filter((u) => u.partners.includes(person));

export const birthsOf = (root: JsonObject, person: string): readonly Union[] =>
  unionsIn(root).filter((u) => u.children.includes(person));

export const bornIn = (root: JsonObject, person: string): Union | undefined =>
  birthsOf(root, person)[0];

const linksIn = (root: JsonObject) => [...linksOf(unionsIn(root))];

function isAbove(root: JsonObject, high: string, low: string): boolean {
  return high !== low && inCircle([...linksIn(root), [low, high]]).has(high);
}

export const OLDER = "This family is written in an older way and can not be changed.";
export const UNDRAWN = "This does not fit the tree as it is now, so it is not saved.";
const CIRCLE = "Then somebody would be their own ancestor.";

const nextOrder = (map: unknown): number =>
  Object.values(obj(map)).reduce<number>((most, v) => {
    const { order } = obj(v);
    return typeof order === "number" ? Math.max(most, order + 1) : most;
  }, Object.keys(obj(map)).length);

export type Write = readonly [readonly string[], Json | undefined];

export function patchOf(root: JsonObject, writes: readonly Write[]): Patch | undefined {
  let at = root;
  let all: Patch | undefined;
  for (const [path, value] of writes) {
    const one = value === undefined ? deleteAt(at, path) : setAt(at, path, value);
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

export const tears = (patch: Patch, root: JsonObject): boolean =>
  faultsIn(applyRoot(patch, root)) > faultsIn(root);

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

export interface Removed {
  readonly id: string;
  readonly at: string;
  readonly who: string;
  readonly name: string;
  readonly parents: readonly string[];
  readonly partners: readonly string[];
  readonly children: readonly string[];
  readonly tie: boolean;
  readonly what?: string;
}

const named = (person: unknown): string => {
  const { name } = obj(person);
  return typeof name !== "string" || /^[\s?]*$/.test(name)
    ? NAMELESS
    : name.replace(/^\?\s+|\s+\?$/g, "");
};

export function nameIn(root: JsonObject, id: string): string {
  const own = obj(root.people)[id];
  const gone = Object.values(obj(root.removed)).find((v) => obj(v).who === id && obj(v).person);
  return named(own ?? obj(gone).person);
}

export function removedIn(root: JsonObject): readonly Removed[] {
  return Object.entries(obj(root.removed))
    .map(([id, v]) => {
      const { at, who, person, unions, what } = obj(v);
      const own = String(who ?? "");
      const families = Object.values(obj(unions)).map((u) => ({
        ups: Object.keys(obj(obj(u).partners)),
        downs: Object.keys(obj(obj(u).children)),
      }));
      const others = (ids: readonly string[]) => ids.filter((p) => p !== own);
      return {
        id,
        at: String(at ?? ""),
        who: own,
        name: person ? named(person) : nameIn(root, own),
        parents: families.filter((f) => f.downs.includes(own)).flatMap((f) => f.ups),
        partners: families.filter((f) => f.ups.includes(own)).flatMap((f) => others(f.ups)),
        children: families.filter((f) => f.ups.includes(own)).flatMap((f) => f.downs),
        tie: person === undefined && unions !== undefined,
        ...(typeof what === "string" && { what }),
      };
    })
    .sort((a, b) => (a.at < b.at ? 1 : -1));
}

const placesOf = (root: JsonObject, id: string): readonly string[] =>
  unionsIn(root)
    .filter((u) => u.partners.includes(id) || u.children.includes(id))
    .map((u) => u.id);

function takeOut(
  root: JsonObject,
  who: string,
  touched: readonly string[],
  how: "whole" | "partners" | "children" | "both",
  makeId: (letter: "p" | "u") => string,
  at: string,
): KinChange {
  const whole = how === "whole";
  const unions = obj(root.unions);
  const was = Object.fromEntries(touched.map((id) => [id, unions[id] as Json]));
  const older = Object.values(was).some((u) =>
    [obj(u).partners, obj(u).children].some((side) => Array.isArray(side)),
  );
  if (older) return { why: OLDER };
  const writes: Write[] = [];
  for (const id of touched) {
    const { partners, children } = obj(unions[id]);
    const from = (side: "partners" | "children", map: unknown) => {
      const goes = how === side || whole || how === "both";
      return { side, goes: goes && Object.hasOwn(obj(map), who), map };
    };
    const sides = [from("partners", partners), from("children", children)];
    const [left = 0, kids = 0] = sides.map(
      ({ goes, map }) => Object.keys(obj(map)).length - (goes ? 1 : 0),
    );
    if (left === 0 || (kids === 0 && left < 2)) writes.push([["unions", id], undefined]);
    else {
      for (const { side, goes } of sides) {
        if (goes) writes.push([["unions", id, side, who], undefined]);
      }
    }
  }
  if (whole) writes.push([["people", who], undefined]);
  const note = {
    at,
    who,
    unions: was,
    ...(whole && { person: obj(root.people)[who] as Json }),
  };
  writes.push([["removed", makeId("u")], note]);
  const patch = patchOf(root, writes);
  if (!patch) return { why: UNDRAWN };
  if (!tears(patch, root)) return { patch, person: who };
  return {
    why: whole
      ? "Others hang on this person, and without them the tree falls apart. Remove those first."
      : how === "children"
        ? "Then this person would stand outside the tree. Remove them instead."
        : "Then one of the two would stand outside the tree. Remove that person instead.",
  };
}

export function putBack(root: JsonObject, entry: string): KinChange {
  const kept = obj(obj(root.removed)[entry]);
  const who = String(kept.who ?? "");
  const people = obj(root.people);
  const unions = obj(root.unions);
  if (!who) return { why: "This is put back already." };
  const whole = kept.person !== undefined;
  if (!whole && !Object.hasOwn(people, who)) {
    return { why: "One of the two is not in the tree any more. Put that person back first." };
  }
  const writes: Write[] = [];
  for (const { path, value } of Array.isArray(kept.bits) ? kept.bits.map(obj) : []) {
    const at = path as string[];
    if (getAt(root, at) === undefined) writes.push([at, value as Json]);
  }
  if (whole) writes.push([["people", who], kept.person as Json]);
  const here = (id: string) => id === who || Object.hasOwn(people, id);
  for (const [id, v] of Object.entries(obj(kept.unions))) {
    const { partners, children, ...rest } = obj(v);
    const side = Object.hasOwn(obj(partners), who) ? "partners" : "children";
    if (Object.hasOwn(unions, id)) {
      const now = obj(obj(unions[id])[side]);
      if (Object.hasOwn(now, who)) continue;
      if (side === "partners" && Object.keys(now).length > 1) {
        return { why: "Somebody else stands in this place now." };
      }
      if (side === "children" && bornIn(root, who)) {
        return { why: "This person is a child of another family now." };
      }
      const own = obj(side === "partners" ? partners : children)[who];
      writes.push([["unions", id, side, who], own]);
      continue;
    }
    const still = (map: unknown, born: boolean) =>
      Object.fromEntries(
        Object.entries(obj(map)).filter(([p]) => here(p) && !(born && bornIn(root, p))),
      );
    const again = { ...rest, partners: still(partners, false), children: still(children, true) };
    const pair = Object.keys(again.partners);
    const kids = Object.keys(again.children);
    if (pair.length === 0 || (pair.length < 2 && kids.length === 0)) {
      if (whole) continue;
      return { why: "The other one is not in the tree any more. Put that person back first." };
    }
    writes.push([["unions", id], again]);
  }
  writes.push([["removed", entry], undefined]);
  const patch = patchOf(root, writes);
  if (!patch) return { why: UNDRAWN };
  if (tears(patch, root)) {
    const kin = Object.values(obj(kept.unions)).flatMap((u) => Object.keys(obj(obj(u).partners)));
    return kin.every(here)
      ? { why: "The families were changed since, and this does not fit them any more." }
      : { why: "The one it hung on is not in the tree any more. Put that person back first." };
  }
  return { patch, person: who };
}

export function kinChange(
  root: JsonObject,
  ask: KinAsk,
  makeId = newKinId,
  at = new Date().toISOString(),
): KinChange {
  const { act, person } = ask;
  const people = obj(root.people);
  const unions = obj(root.unions);
  if (act === "clear") {
    return takeOut(root, person, placesOf(root, person), "both", makeId, at);
  }
  if (act === "mend") {
    const again = ask.name?.trim().normalize("NFC") ?? "";
    if (!again) return { why: "Write a name first." };
    if (!holesIn(root).has(person)) return { why: "This person is in the tree again." };
    const patch = patchOf(root, [[["people", person], { name: again, order: nextOrder(people) }]]);
    return patch ? { patch, person } : { why: UNDRAWN };
  }
  if (!Object.hasOwn(people, person)) return { why: "This person is not in the tree any more." };
  if (act === "remove") {
    return takeOut(root, person, placesOf(root, person), "whole", makeId, at);
  }
  if (act === "untie") {
    const couple = wedIn(root, person).find((u) => u.id === ask.union && u.partners.length > 1);
    if (!couple) return { why: "Choose from whom first." };
    return takeOut(root, ask.leaver ?? person, [couple.id], "partners", makeId, at);
  }
  if (act === "unborn") {
    const from = birthsOf(root, person).find((u) => u.id === ask.union);
    if (!from) return { why: "Choose the family first." };
    return takeOut(root, person, [from.id], "children", makeId, at);
  }
  const name = ask.name?.trim().normalize("NFC") ?? "";
  const joins = act === "tie" || act === "born";
  if (!joins && !name) return { why: "Write a name first." };
  if (ask.union !== undefined && !Object.hasOwn(unions, ask.union)) {
    return { why: "This family was changed meanwhile. Choose again." };
  }
  const other = joins ? ask.other : makeId("p");
  if (!other) return { why: "Choose the other one first." };
  if (joins) {
    if (!Object.hasOwn(people, other)) return { why: "The other one is not in the tree any more." };
    if (other === person) return { why: "Choose somebody else." };
    if (wedIn(root, person).some((u) => u.partners.includes(other))) {
      return { why: "These two are a couple already." };
    }
    if (isAbove(root, person, other) || isAbove(root, other, person)) {
      return { why: "One of them descends from the other." };
    }
    const over = act === "born" ? (unions[ask.union ?? ""] ?? { partners: { [other]: {} } }) : {};
    const above = Object.keys(obj(obj(over).partners)).map((p) => [p, person] as const);
    if (above.length > 0 && inCircle([...linksIn(root), ...above]).size > 0) return { why: CIRCLE };
    const parents = bornIn(root, person)?.partners ?? [];
    if (act === "born" && parents.length > 0) {
      return { why: "The parents are in the tree already." };
    }
    const kin = bornIn(root, other)?.partners ?? [];
    if (act === "tie" && !ask.sure && parents.some((p) => kin.includes(p))) {
      return { why: "These two are brothers or sisters. Tie them all the same?", sure: true };
    }
  }
  const writes: Write[] = [];
  if (!joins) writes.push([["people", other], { name, order: nextOrder(people) }]);
  const start = (partners: readonly string[], children: readonly string[]): Write => [
    ["unions", makeId("u")],
    { order: nextOrder(unions), partners: tied(partners), children: tied(children) },
  ];
  if (act === "born") {
    const write = ask.union ? into(root, ask.union, "children", person) : start([other], [person]);
    if (!write) return { why: OLDER };
    writes.push(write);
  } else if (act === "child") {
    const write = ask.union ? into(root, ask.union, "children", other) : start([person], [other]);
    if (!write) return { why: OLDER };
    writes.push(write);
  } else if (act === "parent") {
    const from = bornIn(root, person);
    if (from && from.partners.length > 1) return { why: "Both parents are in the tree already." };
    const write = from ? into(root, from.id, "partners", other) : start([other], [person]);
    if (!write) return { why: OLDER };
    writes.push(write);
  } else {
    const joined = wedIn(root, person).find((u) => u.id === ask.union);
    if (ask.union && joined?.partners.length !== 1) {
      return { why: "These children have two parents already." };
    }
    const write = ask.union
      ? into(root, ask.union, "partners", other)
      : start([person, other], []);
    if (!write) return { why: OLDER };
    writes.push(write);
  }
  const patch = patchOf(root, writes);
  if (!patch || tears(patch, root)) {
    return { why: UNDRAWN };
  }
  return { patch, person: other };
}
