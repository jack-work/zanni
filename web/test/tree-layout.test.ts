import { describe, expect, it } from "vitest";
import stratiRaw from "../../assets/strati/strati.js";
import { layTree, type Look } from "../src/order/tree-layout";

type Segment = { owner: string; x1: number; y1: number; x2: number; y2: number };
const strati = stratiRaw as { mergeSegments(edges: unknown): Segment[] };
const WIDE: Look = { width: 236, height: 104, indent: 32, gap: 24, aside: 40, sideBySide: true };
const NARROW: Look = { ...WIDE, width: 290, sideBySide: false };

type Rows = { id: string; parent: string | undefined }[];

function grown(seed: number, roots: number, size: number): Rows {
  let s = seed;
  const next = (n: number) => (s = (s * 48271) % 2147483647) % n;
  const up: (number | undefined)[] = Array.from({ length: size }, (_, i) => (i < roots ? undefined : next(i)));
  const rows: Rows = [];
  const walk = (i: number) => {
    rows.push({ id: "n" + i, parent: up[i] === undefined ? undefined : "n" + up[i] });
    up.forEach((p, k) => p === i && walk(k));
  };
  for (let i = 0; i < roots; i++) walk(i);
  return rows;
}

const meet = (a: Segment, b: Segment) => a.x1 <= b.x2 && b.x1 <= a.x2 && a.y1 <= b.y2 && b.y1 <= a.y2;

const forests: [string, Look, Rows][] = [];
for (const [name, look] of [["wide", WIDE], ["narrow", NARROW]] as const) {
  for (let seed = 1; seed <= 25; seed++) forests.push([name + " " + seed, look, grown(seed * 7919, 1 + (seed % 4), 5 + seed * 2)]);
}

describe("the picture of a tree", () => {
  it.each(forests)("tells no wrong parent: %s", (_name, look, rows) => {
    const laid = layTree(rows, look);
    const cards = new Map(laid.nodes.map((n) => [n.id, n]));
    expect(cards.size).toBe(rows.length);
    expect(laid.edges.map((e) => e.to + "<" + e.from).sort()).toEqual(rows.filter((r) => r.parent).map((r) => r.id + "<" + r.parent).sort());

    const segments = strati.mergeSegments(laid.edges);
    for (const [i, a] of segments.entries()) for (const b of segments.slice(i + 1)) if (a.owner !== b.owner) expect(meet(a, b), a.owner + " and " + b.owner).toBe(false);

    for (const s of segments) {
      for (const c of laid.nodes) {
        const inside = s.x2 > c.x && s.x1 < c.x + c.width && s.y2 > c.y && s.y1 < c.y + c.height;
        expect(inside, s.owner + " over " + c.id).toBe(false);
      }
    }
    for (const [i, a] of laid.nodes.entries()) {
      for (const b of laid.nodes.slice(i + 1)) expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
      expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= laid.width && a.y + a.height <= laid.height).toBe(true);
    }
    for (const e of laid.edges) {
      const from = cards.get(e.from)!;
      const to = cards.get(e.to)!;
      const end = e.points.at(-1)!;
      expect(e.points[0]!.y).toBe(from.y + from.height);
      expect(end.x === to.x || (end.y === to.y && end.x === to.x + to.width / 2)).toBe(true);
      expect(to.y).toBeGreaterThan(from.y);
    }
  });

  it("puts the children of an unfolded owner before the next owner on a narrow screen", () => {
    const rows: Rows = [{ id: "a", parent: undefined }, { id: "a1", parent: "a" }, { id: "a2", parent: "a" }, { id: "b", parent: undefined }];
    const y = new Map(layTree(rows, NARROW).nodes.map((n) => [n.id, n.y]));
    expect([...y].sort((p, q) => p[1] - q[1]).map(([id]) => id)).toEqual(["a", "a1", "a2", "b"]);
  });
});
