import type { JsonObject } from "figaro-forms";
import type { Knot, PicturePlan, TreeDetail, TreeFact, TreeItem } from "zanni-react";
import stratiRaw from "../../../assets/strati/strati.js";
import { renderSite } from "../../../bin/tree-site.mjs";
import type { Drawn, Place } from "../order/drawn";
import { layoutInput } from "../tree/families";
import { treeFromForm } from "../tree/form";

type Root = Readonly<Record<string, unknown>>;
type Site = ReturnType<typeof renderSite>;

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Routed {
  readonly nodes: readonly { id: string; x: number; y: number }[];
  readonly edges: readonly { from: string; to: string; points: readonly Point[] }[];
  readonly joins?: readonly { from: string; points: readonly Point[] }[];
  readonly hubs?: readonly { id: string; sources: readonly string[]; targets: readonly string[] }[];
}

const strati = stratiRaw as { layout(graph: object, options: object): Routed };

export const KIN = "kin:";
export const NAMELESS = "Name not recorded";
const LOOK = { card: { width: 196, height: 70 }, gap: 24, branchGap: 60, spouse: 1 };

const isObj = (v: unknown): v is Root => typeof v === "object" && v !== null && !Array.isArray(v);

function copiedAt(root: Root): string {
  const at = isObj(root.copied) ? root.copied.at : undefined;
  return typeof at === "string" ? at.slice(0, 10) : "";
}

export const isFamily = (root: Root): boolean => isObj(root.people) && isObj(root.unions);

export function kinId(form: string, person: string): string {
  let a = 0xcbf29ce484222325n;
  for (const c of form + "/" + person) {
    a = BigInt.asUintN(64, (a ^ BigInt(c.codePointAt(0) as number)) * 0x100000001b3n);
  }
  return KIN + a.toString(16).padStart(16, "0");
}

interface Doc {
  readonly people: readonly Record<string, unknown>[];
  readonly unions: readonly { id: string; partners: string[]; children: string[] }[];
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
    unions: inOrder(doc.unions, root.unions),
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

interface Island {
  readonly map: Site["map"];
  readonly people: ReadonlyMap<string, string>;
}

function plainMap(ids: readonly string[], doc: Doc): Site["map"] {
  const unions = doc.unions.filter((u) => u.partners.some((p) => ids.includes(p)));
  const named = new Map(doc.people.map((p) => [p.id as string, p]));
  return {
    founder: ids[0] as string,
    nodes: ids.map((id) => {
      const name = String(named.get(id)?.name ?? "");
      const title = /^[\s?]*$/.test(name) ? NAMELESS : name;
      return { id, title, gen: 1, kind: "lead", mark: "idle", line: "", summary: "", footer: "" };
    }),
    edges: unions.flatMap((u) =>
      u.partners.flatMap((p) => u.children.map((c): [string, string] => [p, c])),
    ),
    couples: unions.flatMap(({ partners: [a, b] }) => (a && b ? [[a, b] as [string, string]] : [])),
  };
}

function islandSite(ids: readonly string[], doc: Doc): Island {
  const own = new Set(ids);
  const part = {
    people: doc.people.filter((p) => own.has(p.id as string)),
    unions: doc.unions.filter((u) => [...u.partners, ...u.children].some((id) => own.has(id))),
  };
  try {
    const site = renderSite(part, { asOf: new Date().getFullYear(), livingDetail: true });
    return { map: site.map, people: new Map([...site.ids].map(([id, short]) => [short, id])) };
  } catch {
    return { map: plainMap(ids, part), people: new Map(ids.map((id) => [id, id])) };
  }
}

export function faultsIn(root: Root): number {
  return holesIn(root).size + islandsOf(familyDoc(root)).length;
}



const eventIn = (v: unknown): string => {
  const { date, place } = isObj(v) ? v : {};
  return [date, place].filter((x) => typeof x === "string" && x !== "").join(", ");
};

function hangers(site: Pick<Site, "map">): Map<string, string> {
  const { nodes, edges, couples, founder } = site.map;
  const born = new Set(edges.map(([, child]) => child));
  const partners = new Map<string, string[]>();
  const children = new Map<string, string[]>();
  const push = (to: Map<string, string[]>, key: string, id: string) =>
    to.set(key, [...(to.get(key) ?? []), id]);
  for (const [a, b] of couples) {
    push(partners, a, b);
    push(partners, b, a);
  }
  for (const [parent, child] of edges) push(children, parent, child);
  const over = new Map<string, string>();
  const seen = new Set<string>();
  for (const seed of [founder, ...nodes.map((n) => n.id)]) {
    if (seen.has(seed)) continue;
    seen.add(seed);
    const queue = [seed];
    for (const id of queue) {
      const wed = (partners.get(id) ?? []).filter((p) => !born.has(p));
      for (const next of [...wed, ...(children.get(id) ?? [])]) {
        if (seen.has(next)) continue;
        seen.add(next);
        over.set(next, id);
        queue.push(next);
      }
    }
  }
  return over;
}

const APART = 72;

function planOf(islands: readonly Island[], idOf: (person: string) => string): PicturePlan {
  const inputs = islands.map(({ map: { nodes, edges, couples } }) =>
    layoutInput(nodes, edges, couples, LOOK),
  );
  return (sizeOf) => {
    let aside = 0;
    const at = new Map<string, Point>();
    const knots: Knot[] = [];
    islands.forEach(({ people }, i) => {
      const input = inputs[i] as (typeof inputs)[number];
      const kin = (short: string) => idOf(people.get(short) as string);
      const slide = (points: readonly Point[]) => points.map(({ x, y }) => ({ x: x + aside, y }));
      const sized = input.graph.nodes.map((n) => ({ ...n, ...sizeOf(kin(n.id)) }));
      const laid = strati.layout({ ...input.graph, nodes: sized }, input.options);
      for (const { id, x, y } of laid.nodes) at.set(kin(id), { x: x + aside, y });
      for (const hub of laid.hubs ?? []) {
        const legs = laid.edges.filter((e) => e.from === hub.id);
        knots.push({
          id: i + ":" + hub.id,
          ups: hub.sources.map(kin),
          downs: legs.map((e) => kin(e.to)),
          joint: slide(laid.joins?.find((j) => j.from === hub.id)?.points ?? []),
          legs: legs.map((e) => slide(e.points)),
        });
      }
      aside += Math.max(...sized.map((n) => n.width + (at.get(kin(n.id))?.x ?? 0) - aside)) + APART;
    });
    return { at, knots };
  };
}

const HOLE = "missing";
const LOOSE = "not tied to the tree";

function draw(form: string, root: Root): Drawn {
  const doc = familyDoc(root);
  const holes = holesIn(root);
  const record = new Map(doc.people.map((p) => [p.id as string, p]));
  const islands = islandsOf(doc).map((ids) => islandSite(ids, doc));
  if (islands.length === 0) return unreadable(form);
  const idOf = (person: string) => kinId(form, person);
  const nodes: TreeItem[] = [];
  const details = new Map<string, () => TreeDetail>();
  const spots = new Map<string, Place>();
  const copy = copiedAt(root);
  islands.forEach(({ map, people }, i) => {
    const over = hangers({ map });
    const own = (short: string) => people.get(short) as string;
    const kin = (name: string, ids: Iterable<string>): TreeFact[] =>
      [...new Set(ids)].map((id) => ({ name, node: idOf(own(id)) }));
    for (const n of map.nodes) {
      const person = own(n.id);
      const p = record.get(person) ?? {};
      const up = over.get(n.id);
      const { given, family } = p;
      const aka = Array.isArray(p.aka) ? (p.aka as { name: string; source: string }[]) : [];
      const names = [...aka.map((a) => a.name), given, family];
      const said = names.filter((x): x is string => typeof x === "string" && x !== "");
      const hole = holes.has(person);
      const fault = hole ? HOLE : i > 0 ? LOOSE : undefined;
      nodes.push({
        id: idOf(person),
        title: hole ? "Somebody" : n.title,
        state: { word: hole ? "no name" : n.line, tone: n.kind === "spouse" ? "off" : "idle" },
        face: { kind: "person" },
        ...(fault && { tags: [{ word: fault, tone: "bad" as const }] }),
        ...(said.length > 0 && { names: said }),
        ...(up !== undefined && { parent: idOf(own(up)) }),
      });
      const wed = map.couples.flatMap(([a, b]) => (a === n.id ? [b] : b === n.id ? [a] : []));
      const facts: TreeFact[] = copy
        ? [
            { name: "born", value: eventIn(p.born) },
            { name: "died", value: eventIn(p.died) },
            ...aka.map((a) => ({
              name: "also known as",
              value: a.name + " (" + a.source + ")",
            })),
          ].filter((f) => f.value !== "")
        : [];
      facts.push(
        ...kin("married to", wed),
        ...kin("child of", map.edges.filter(([, c]) => c === n.id).map(([a]) => a)),
        ...kin("parent of", map.edges.filter(([a]) => a === n.id).map(([, c]) => c)),
      );
      if (copy) facts.push({ name: "copied", value: copy + "; it is changed where it came from" });
      else spots.set(idOf(person), { form, path: ["people", person] });
      details.set(idOf(person), () => ({ facts, sections: [] }));
    }
  });
  return { nodes, details, spots, plan: planOf(islands, idOf), left: 0, nextAt: Infinity };
}

function unreadable(form: string): Drawn {
  const state = { word: "can not be drawn as a family tree", tone: "bad" as const };
  return {
    nodes: [{ id: form, title: "Family tree", state }],
    details: new Map([[form, () => ({ facts: [], sections: [] })]]),
    left: 0,
    nextAt: Infinity,
  };
}

const kept = new WeakMap<Root, { readonly unions: unknown; readonly drawn: Drawn }>();

export function familyTree(form: string, root: Root): Drawn {
  const people = root.people as Root;
  const was = kept.get(people);
  if (was && was.unions === root.unions) return was.drawn;
  let drawn: Drawn;
  try {
    drawn = draw(form, root);
  } catch {
    drawn = unreadable(form);
  }
  kept.set(people, { unions: root.unions, drawn });
  return drawn;
}
