import type { JsonObject } from "figaro-forms";
import { treeFromForm } from "../tree/form";

export type Root = Readonly<Record<string, unknown>>;

export interface Union {
  readonly id: string;
  readonly partners: readonly string[];
  readonly children: readonly string[];
}

export interface Doc {
  readonly people: readonly Record<string, unknown>[];
  readonly unions: readonly Union[];
}

export const KIN = "kin:";
export const NAMELESS = "Name not recorded";

export const isObj = (v: unknown): v is Root =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export const isFamily = (root: Root): boolean => isObj(root.people) && isObj(root.unions);

export function kinId(form: string, person: string): string {
  let a = 0xcbf29ce484222325n;
  for (const c of form + "/" + person) {
    a = BigInt.asUintN(64, (a ^ BigInt(c.codePointAt(0) as number)) * 0x100000001b3n);
  }
  return KIN + a.toString(16).padStart(16, "0");
}

const orderIn = (from: unknown, id: string): number => {
  const one = isObj(from) ? from[id] : undefined;
  return isObj(one) && typeof one.order === "number" ? one.order : Infinity;
};

export function holesIn(root: Root): ReadonlySet<string> {
  const people = isObj(root.people) ? root.people : {};
  const unions = isObj(root.unions) ? Object.values(root.unions) : [];
  const named = unions.flatMap((u) =>
    (isObj(u) ? [u.partners, u.children] : []).flatMap((side) =>
      Array.isArray(side) ? side : isObj(side) ? Object.keys(side) : [],
    ),
  );
  return new Set(named.filter((id) => typeof id === "string" && !Object.hasOwn(people, id)));
}

export function familyDoc(root: Root): Doc {
  const holes = Object.fromEntries([...holesIn(root)].map((id) => [id, {}]));
  const people = { ...holes, ...(isObj(root.people) ? root.people : {}) };
  const doc = treeFromForm({ ...root, people } as JsonObject) as Doc;
  const inOrder = <T extends { readonly id?: unknown }>(list: readonly T[], from: unknown) => {
    const keyed = list.map((one) => [orderIn(from, one.id as string), one] as const);
    return keyed.sort(([a], [b]) => (a === b ? 0 : a - b)).map(([, one]) => one);
  };
  return {
    ...doc,
    people: inOrder(doc.people, root.people),
    unions: inOrder(doc.unions, root.unions).filter((u) => u.partners.length > 0),
  };
}

export function islandsOf({ people, unions }: Doc): readonly (readonly string[])[] {
  const near = new Map(people.map((p) => [p.id as string, new Set<string>()]));
  for (const u of unions) {
    const group = [...u.partners, ...u.children];
    for (const a of group) for (const b of group) near.get(a)?.add(b);
  }
  const seen = new Set<string>();
  const islands: string[][] = [];
  for (const id of near.keys()) {
    if (seen.has(id)) continue;
    const island = [id];
    seen.add(id);
    for (const one of island) {
      for (const next of near.get(one) ?? []) {
        if (seen.has(next)) continue;
        seen.add(next);
        island.push(next);
      }
    }
    islands.push(island);
  }
  return islands.sort((a, b) => b.length - a.length);
}

export interface Faults {
  readonly holes: ReadonlySet<string>;
  readonly loose: ReadonlySet<string>;
  readonly twice: ReadonlySet<string>;
  readonly crowded: ReadonlySet<string>;
  readonly circle: ReadonlySet<string>;
}

type Links = Iterable<readonly [string, string]>;

export function inCircle(links: Links): ReadonlySet<string> {
  const down = new Map<string, string[]>();
  for (const [from, to] of links) down.set(from, [...(down.get(from) ?? []), to]);
  const under = new Map<string, number>();
  for (const kids of down.values()) for (const k of kids) under.set(k, (under.get(k) ?? 0) + 1);
  const free = [...down.keys()].filter((id) => !under.has(id));
  for (const id of free) {
    for (const k of down.get(id) ?? []) {
      const left = (under.get(k) as number) - 1;
      under.set(k, left);
      if (left === 0) free.push(k);
    }
  }
  const suspects = [...under].filter(([, n]) => n > 0).map(([id]) => id);
  const meets = (start: string): boolean => {
    const seen = new Set(down.get(start));
    for (const one of seen) for (const k of down.get(one) ?? []) seen.add(k);
    return seen.has(start);
  };
  return new Set(suspects.filter(meets));
}

export function* linksOf(unions: readonly Union[]): Links {
  for (const u of unions) for (const p of u.partners) for (const c of u.children) yield [p, c];
}

export function faultsOf(root: Root): Faults {
  const doc = familyDoc(root);
  const born = new Set<string>();
  const twice = new Set<string>();
  for (const c of doc.unions.flatMap((u) => u.children)) (born.has(c) ? twice : born).add(c);
  const crowded = doc.unions.filter((u) => u.partners.length > 2);
  return {
    holes: holesIn(root),
    loose: new Set(islandsOf(doc).slice(1).flat()),
    twice,
    crowded: new Set(crowded.flatMap((u) => u.partners)),
    circle: inCircle(linksOf(doc.unions)),
  };
}

export function faultsIn(root: Root): number {
  const { holes, twice, crowded, circle } = faultsOf(root);
  const islands = islandsOf(familyDoc(root)).length;
  return islands + holes.size + twice.size + crowded.size + circle.size;
}
