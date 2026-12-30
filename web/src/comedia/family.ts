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

export function familyDoc(root: Root): Doc {
  const doc = treeFromForm(root as JsonObject) as Doc;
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

const eventIn = (v: unknown): string => {
  const { date, place } = isObj(v) ? v : {};
  return [date, place].filter((x) => typeof x === "string" && x !== "").join(", ");
};

function hangers(site: Site): Map<string, string> {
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

function planOf(site: Site, idOf: (person: string) => string): PicturePlan {
  const { nodes, edges, couples } = site.map;
  const input = layoutInput(nodes, edges, couples, LOOK);
  return (sizeOf) => {
    const sized = input.graph.nodes.map((n) => ({ ...n, ...sizeOf(idOf(n.id)) }));
    const laid = strati.layout({ ...input.graph, nodes: sized }, input.options);
    const knots = (laid.hubs ?? []).map((hub): Knot => {
      const legs = laid.edges.filter((e) => e.from === hub.id);
      return {
        id: hub.id,
        ups: hub.sources.map(idOf),
        downs: legs.map((e) => idOf(e.to)),
        joint: laid.joins?.find((j) => j.from === hub.id)?.points ?? [],
        legs: legs.map((e) => e.points),
      };
    });
    return { at: new Map(laid.nodes.map((n) => [idOf(n.id), n])), knots };
  };
}

function draw(form: string, root: Root): Drawn {
  const doc = familyDoc(root);
  const site = renderSite(doc, { asOf: new Date().getFullYear(), livingDetail: true });
  const own = new Map<string, string>();
  const record = new Map<string, Record<string, unknown>>();
  for (const p of doc.people) {
    const short = site.ids.get(p.id as string) as string;
    own.set(short, kinId(form, p.id as string));
    record.set(short, p);
  }
  const idOf = (short: string) => own.get(short) as string;
  const over = hangers(site);
  const nodes = site.map.nodes.map((n): TreeItem => {
    const up = over.get(n.id);
    const { given, family, aka } = record.get(n.id) ?? {};
    const spelled = Array.isArray(aka) ? (aka as { name: string }[]).map((a) => a.name) : [];
    const names = [...spelled, given, family].filter((x) => typeof x === "string" && x !== "");
    const { title, line, kind } = n;
    return {
      id: idOf(n.id),
      title,
      state: { word: line, tone: kind === "spouse" ? "off" : "idle" },
      face: { kind: "person" },
      ...(names.length > 0 && { names: names as string[] }),
      ...(up !== undefined && { parent: idOf(up) }),
    };
  });
  const details = new Map<string, () => TreeDetail>();
  const spots = new Map<string, Place>();
  const copy = copiedAt(root);
  const kin = (name: string, ids: Iterable<string>): TreeFact[] =>
    [...new Set(ids)].map((id) => ({ name, node: idOf(id) }));
  for (const { id } of site.map.nodes) {
    const p = record.get(id) ?? {};
    const { edges, couples } = site.map;
    const wed = couples.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []));
    const parents = edges.filter(([, c]) => c === id).map(([a]) => a);
    const aka = Array.isArray(p.aka) ? (p.aka as { name: string; source: string }[]) : [];
    const own: TreeFact[] = [
      { name: "born", value: eventIn(p.born) },
      { name: "died", value: eventIn(p.died) },
      ...aka.map((a) => ({ name: "also known as", value: a.name + " (" + a.source + ")" })),
    ].filter((f) => f.value !== "" && (copy !== "" || f.name === "also known as"));
    const facts = [...own];
    facts.push(
      ...kin("married to", wed),
      ...kin("child of", parents),
      ...kin("parent of", edges.filter(([a]) => a === id).map(([, c]) => c)),
    );
    if (copy) facts.push({ name: "copied", value: copy + "; it is changed where it came from" });
    else spots.set(idOf(id), { form, path: ["people", p.id as string] });
    details.set(idOf(id), () => ({ facts, sections: [] }));
  }
  return { nodes, details, spots, plan: planOf(site, idOf), left: 0, nextAt: Infinity };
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
