import type { JsonObject } from "figaro-forms";
import type { TreeDetail, TreeFact, TreeItem } from "zanni-react";
import { renderSite } from "../../../bin/tree-site.mjs";
import type { Drawn, Place } from "../order/drawn";
import {
  familyDoc,
  faultsOf,
  inCircle,
  isObj,
  islandsOf,
  kinId,
  linksOf,
  NAMELESS,
  type Doc,
  type Faults,
  type Root,
  type Union,
} from "./family-doc";
import { farCouples, planOf, type Island, type SiteMap } from "./family-plan";

export {
  familyDoc,
  faultsIn,
  faultsOf,
  holesIn,
  isFamily,
  islandsOf,
  KIN,
  kinId,
} from "./family-doc";

function copiedAt(root: Root): string {
  const at = isObj(root.copied) ? root.copied.at : undefined;
  return typeof at === "string" ? at.slice(0, 10) : "";
}

function plainMap(ids: readonly string[], doc: Doc): SiteMap {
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

function soundUnions(doc: Doc, faults: Faults): readonly Union[] {
  if (faults.twice.size === 0 && faults.circle.size === 0) return doc.unions;
  const born = new Set<string>();
  const links: (readonly [string, string])[] = [];
  return doc.unions.map((u) => {
    const children = u.children.filter((c) => {
      if (born.has(c)) return false;
      const more = u.partners.map((p) => [p, c] as const);
      if (inCircle([...links, ...more]).size > 0) return false;
      links.push(...more);
      born.add(c);
      return true;
    });
    return { ...u, children };
  });
}

const ROMAN = [
  ["X", 10],
  ["IX", 9],
  ["V", 5],
  ["IV", 4],
  ["I", 1],
] as const;

function roman(n: number): string {
  const step = ROMAN.find(([, worth]) => worth <= n);
  return step ? step[0] + roman(n - step[1]) : "";
}

function generations(head: string, unions: readonly Union[], far: ReadonlySet<string>) {
  const gens = new Map<string, number>();
  const queue: string[] = [];
  const place = (id: string, gen: number) => {
    if (gens.has(id)) return;
    gens.set(id, gen);
    queue.push(id);
  };
  const wed = (over: boolean) => {
    for (const { partners } of unions) {
      const known = partners.find((p) => gens.has(p));
      const next = partners.find((p) => !gens.has(p));
      if (known === undefined || next === undefined) continue;
      if (over || !far.has(known + "+" + next)) return () => place(next, gens.get(known) as number);
    }
    return undefined;
  };
  place(head, 1);
  for (;;) {
    for (const id of queue) {
      const gen = gens.get(id) as number;
      for (const { partners, children } of unions) {
        if (partners.includes(id)) children.forEach((c) => place(c, gen + 1));
        if (children.includes(id)) partners.forEach((p) => place(p, gen - 1));
      }
    }
    queue.length = 0;
    const next = wed(false) ?? wed(true);
    if (!next) break;
    next();
  }
  const top = Math.min(...gens.values());
  return new Map([...gens].map(([id, gen]) => [id, gen - top + 1]));
}

function islandSite(ids: readonly string[], doc: Doc): Island {
  const own = new Set(ids);
  const part = {
    people: doc.people.filter((p) => own.has(p.id as string)),
    unions: doc.unions.filter((u) => u.partners.some((id) => own.has(id))),
  };
  const far = farCouples(part.unions);
  try {
    const { map, ids: shorts } = renderSite(part, {
      asOf: new Date().getFullYear(),
      livingDetail: true,
    });
    const people = new Map([...shorts].map(([id, short]) => [short, id]));
    const short = (pair: readonly string[]) => pair.map((id) => shorts.get(id) as string);
    const told = new Set(map.couples.map(([a, b]) => a + "+" + b));
    const more = part.unions
      .flatMap(({ partners: [first = "", ...rest] }) => rest.map((p) => short([first, p])))
      .filter(([a, b]) => !told.has(a + "+" + b)) as [string, string][];
    const head = people.get(map.founder) as string;
    const apart = new Set(far.flatMap(([a, b]) => [a + "+" + b, b + "+" + a]));
    const gens = generations(head, part.unions, apart);
    const nodes = map.nodes.map((n) => {
      const gen = gens.get(people.get(n.id) as string) ?? n.gen;
      return { ...n, gen, line: n.line.replace(/^Generation .*/, "Generation " + roman(gen)) };
    });
    return {
      map: { ...map, nodes, couples: [...map.couples, ...more] },
      people,
      far: far.map(short),
    };
  } catch {
    return { map: plainMap(ids, part), people: new Map(ids.map((id) => [id, id])), far };
  }
}

const eventIn = (v: unknown): string => {
  const { date, place } = isObj(v) ? v : {};
  return [date, place].filter((x) => typeof x === "string" && x !== "").join(", ");
};

function hangers(map: SiteMap): Map<string, string> {
  const { nodes, edges, couples, founder } = map;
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

function wrongWith(person: string, faults: Faults): readonly string[] {
  return [
    faults.holes.has(person) && "missing",
    faults.loose.has(person) && !faults.holes.has(person) && "not tied to the tree",
    faults.twice.has(person) && "child of two families",
    faults.crowded.has(person) && "more than two parents in one family",
    faults.circle.has(person) && "their own ancestor",
  ].filter((said) => said !== false);
}

function draw(form: string, root: Root): Drawn {
  const doc = familyDoc(root);
  const faults = faultsOf(root);
  const record = new Map(doc.people.map((p) => [p.id as string, p]));
  const sound = { ...doc, unions: soundUnions(doc, faults) };
  const strays = doc.unions.flatMap((u, i) =>
    u.children
      .filter((c) => !sound.unions[i]?.children.includes(c))
      .flatMap((c) => u.partners.filter((p) => p !== c).map((p) => [p, c] as const)),
  );
  const islands = islandsOf(sound).map((ids) => islandSite(ids, sound));
  if (islands.length === 0) return unreadable(form);
  const idOf = (person: string) => kinId(form, person);
  const nodes: TreeItem[] = [];
  const details = new Map<string, () => TreeDetail>();
  const spots = new Map<string, Place>();
  const copy = copiedAt(root);
  const kin = (name: string, ids: readonly string[]): TreeFact[] =>
    [...new Set(ids)].map((id) => ({ name, node: idOf(id) }));
  for (const { map, people } of islands) {
    const over = hangers(map);
    for (const n of map.nodes) {
      const person = people.get(n.id) as string;
      const p = record.get(person) ?? {};
      const up = over.get(n.id);
      const { given, family } = p;
      const aka = Array.isArray(p.aka) ? (p.aka as { name: string; source: string }[]) : [];
      const names = [...aka.map((a) => a.name), given, family];
      const said = names.filter((x): x is string => typeof x === "string" && x !== "");
      const hole = faults.holes.has(person);
      const wrong = wrongWith(person, faults);
      nodes.push({
        id: idOf(person),
        title: hole ? "Somebody" : n.title,
        state: { word: hole ? "no name" : n.line, tone: n.kind === "spouse" ? "off" : "idle" },
        face: { kind: "person" },
        ...(wrong.length > 0 && { tags: wrong.map((word) => ({ word, tone: "bad" as const })) }),
        ...(said.length > 0 && { names: said }),
        ...(up !== undefined && { parent: idOf(people.get(up) as string) }),
      });
      const wed = doc.unions.filter((u) => u.partners.includes(person));
      const born = doc.unions.filter((u) => u.children.includes(person));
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
        ...kin("married to", wed.flatMap((u) => u.partners.filter((q) => q !== person))),
        ...kin("child of", born.flatMap((u) => u.partners)),
        ...kin("parent of", wed.flatMap((u) => u.children)),
      );
      if (copy) facts.push({ name: "copied", value: copy + "; it is changed where it came from" });
      else spots.set(idOf(person), { form, path: ["people", person] });
      details.set(idOf(person), () => ({ facts, sections: [] }));
    }
  }
  return { nodes, details, spots, plan: planOf(islands, strays, idOf), left: 0, nextAt: Infinity };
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
