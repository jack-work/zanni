import type { Knot, PicturePlan } from "zanni-react";
import stratiRaw from "../../../assets/strati/strati.js";
import type { renderSite } from "../../../bin/tree-site.mjs";
import { layoutInput } from "../tree/families";
import { inCircle, linksOf, type Union } from "./family-doc";

export type SiteMap = ReturnType<typeof renderSite>["map"];

export interface Island {
  readonly map: SiteMap;
  readonly people: ReadonlyMap<string, string>;
  readonly far: readonly (readonly string[])[];
}

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Hub {
  readonly id: string;
  readonly sources: readonly string[];
  readonly targets: readonly string[];
}

interface Routed {
  readonly nodes: readonly { id: string; x: number; y: number }[];
  readonly edges: readonly { from: string; to: string; points: readonly Point[] }[];
  readonly joins?: readonly { from: string; points: readonly Point[] }[];
}

interface Sized {
  readonly id: string;
  readonly width: number;
  readonly height: number;
}

const strati = stratiRaw as { layout(graph: object, options: object): Routed };

const LOOK = { card: { width: 196, height: 70 }, gap: 24, branchGap: 60, spouse: 1 };
const APART = 72;
const PADDING = 24;

const pairOf = (ids: readonly string[]): string => [...ids].sort().join("+");

export function farCouples(unions: readonly Union[]): readonly (readonly [string, string])[] {
  const row = new Map<string, string>();
  const rowOf = (id: string): string => {
    let at = id;
    for (let next = row.get(at); next !== undefined; next = row.get(at)) at = next;
    return at;
  };
  const links = [...linksOf(unions)];
  const sound = () => inCircle(links.map(([a, b]) => [rowOf(a), rowOf(b)] as const)).size === 0;
  const far: [string, string][] = [];
  for (const { partners } of unions) {
    const [first = "", ...rest] = partners;
    for (const mate of rest) {
      const [a, b] = [rowOf(first), rowOf(mate)];
      if (a === b) continue;
      row.set(a, b);
      if (sound()) continue;
      row.delete(a);
      far.push([first, mate]);
    }
  }
  return far;
}

function plainRows(map: SiteMap, sized: readonly Sized[]): ReadonlyMap<string, Point> {
  const ends = new Map<number, number>();
  const size = new Map(sized.map((n) => [n.id, n]));
  const tall = Math.max(...sized.map((n) => n.height)) + LOOK.branchGap;
  return new Map(
    map.nodes.map((n) => {
      const x = ends.get(n.gen) ?? PADDING;
      ends.set(n.gen, x + (size.get(n.id)?.width ?? LOOK.card.width) + LOOK.gap);
      return [n.id, { x, y: PADDING + (n.gen - 1) * tall }];
    }),
  );
}

interface Laid {
  readonly at: ReadonlyMap<string, Point>;
  readonly knots: readonly Knot[];
}

function islandLayout({ map, far: apart }: Island) {
  const { graph, options } = layoutInput(map.nodes, map.edges, map.couples, LOOK);
  const hubs: readonly Hub[] = graph.hubs;
  const distant = new Set(apart.map(pairOf));
  const beside = new Set(hubs.filter((h) => !distant.has(pairOf(h.sources))));
  const gens = new Map(map.nodes.map((n) => [n.id, n.gen]));
  const turned = (h: Hub): Hub =>
    beside.has(h)
      ? h
      : { ...h, sources: [...h.sources].sort((a, b) => gens.get(b)! - gens.get(a)!) };
  const own = hubs.map(turned);
  const seated = own.map((h, i) =>
    beside.has(hubs[i] as Hub) ? h : { ...h, sources: h.sources.slice(0, 1) },
  );
  const farther = own
    .filter((_, i) => !beside.has(hubs[i] as Hub))
    .map((h) => farKnot("far " + h.id, h.sources[0] as string, h.sources[1] as string));
  const plain = (h: Hub): Knot => ({
    id: h.id,
    ups: h.sources,
    downs: h.targets,
    joint: [],
    legs: [],
    loose: true,
  });
  return (sizeOf: (id: string) => Omit<Sized, "id">): Laid => {
    const nodes = graph.nodes.map((n) => ({ ...n, ...sizeOf(n.id) }));
    try {
      const laid = strati.layout({ nodes, hubs: seated }, options);
      const knots = seated.map((h): Knot => {
        const legs = laid.edges.filter((e) => e.from === h.id);
        return {
          id: h.id,
          ups: h.sources,
          downs: legs.map((e) => e.to),
          joint: laid.joins?.find((j) => j.from === h.id)?.points ?? [],
          legs: legs.map((e) => e.points),
        };
      });
      return { at: new Map(laid.nodes.map((n) => [n.id, n])), knots: [...knots, ...farther] };
    } catch {
      return { at: plainRows(map, nodes), knots: [...seated.map(plain), ...farther] };
    }
  };
}

const farKnot = (id: string, a: string, b: string): Knot => ({
  id,
  ups: [a, b],
  downs: [],
  joint: [],
  legs: [],
  far: true,
});

export function planOf(
  islands: readonly Island[],
  strays: readonly (readonly [string, string])[],
  idOf: (person: string) => string,
): PicturePlan {
  const layouts = islands.map(islandLayout);
  return (sizeOf) => {
    let aside = 0;
    const at = new Map<string, Point>();
    const knots: Knot[] = [];
    islands.forEach(({ people }, i) => {
      const kin = (short: string) => idOf(people.get(short) as string);
      const from = aside;
      const slide = (points: readonly Point[]) => points.map(({ x, y }) => ({ x: x + from, y }));
      const laid = (layouts[i] as (typeof layouts)[number])((id) => sizeOf(kin(id)));
      for (const [id, { x, y }] of laid.at) {
        at.set(kin(id), { x: x + from, y });
        aside = Math.max(aside, x + from + sizeOf(kin(id)).width + APART);
      }
      for (const k of laid.knots) {
        knots.push({
          ...k,
          id: i + ":" + k.id,
          ups: k.ups.map(kin),
          downs: k.downs.map(kin),
          joint: slide(k.joint),
          legs: k.legs.map(slide),
        });
      }
    });
    strays.forEach(([a, b], i) => knots.push(farKnot("stray " + i, idOf(a), idOf(b))));
    return { at, knots };
  };
}
