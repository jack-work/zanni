import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { layoutInput, TREE_LOOK } from "../src/tree/families";

interface Case {
  readonly name: string;
  readonly look?: "page";
  readonly card?: { width: number; height: number };
  readonly gap?: number;
  readonly branchGap?: number;
  readonly spouse?: number;
  readonly nodes: { id: string; gen: number; kind?: string }[];
  readonly edges: [string, string][];
  readonly couples: [string, string][];
  readonly rows: Record<string, number>;
  readonly strokes: string[];
  readonly joins: number;
  readonly apart?: [string, string, number][];
  readonly boxes?: Record<string, [number, number, number]>;
  readonly units?: string[][];
}

interface Box {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

const strati = createRequire(import.meta.url)("../../assets/strati/strati.js");
const { cases } = JSON.parse(readFileSync("test/fixtures/tree-rows.json", "utf8")) as { cases: Case[] };

describe("the family tree seats rows by lineage", () => {
  it.each(cases)("$name", (c) => {
    const { card, gap, branchGap, spouse, nodes, edges, couples, rows, strokes, joins } = c;
    const look = c.look === "page" ? TREE_LOOK : { card: card!, gap: gap!, branchGap, spouse };
    const input = layoutInput(nodes, edges, couples, look);
    const laid = strati.layout(input.graph, input.options) as {
      nodes: Box[];
      edges: { from: string; to: string }[];
      joins: unknown[];
    };
    expect(laid.edges.map((e) => e.from + " > " + e.to).sort()).toEqual(strokes);
    expect(laid.joins.length).toBe(joins);
    const tops = new Map<number, number>();
    for (const n of laid.nodes) {
      const mid = n.y + n.height / 2;
      tops.set(mid, Math.min(tops.get(mid) ?? Infinity, n.y));
    }
    const mids = [...tops.keys()].sort((a, b) => a - b);
    const row = (n: Box) => mids.indexOf(n.y + n.height / 2) + 1;
    expect(Object.fromEntries(laid.nodes.map((n) => [n.id, row(n)]))).toEqual(rows);
    const at = new Map(laid.nodes.map((n) => [n.id, n]));
    for (const [left, right, space] of c.apart ?? []) {
      const a = at.get(left)!, b = at.get(right)!;
      expect(b.x - a.x - a.width, `${left} to ${right}`).toBe(space);
    }
    for (const [id, [width, height, drop]] of Object.entries(c.boxes ?? {})) {
      const n = at.get(id)!, top = Math.min(...laid.nodes.filter((m) => row(m) === row(n)).map((m) => m.y));
      expect([n.width, n.height, n.y - top], id).toEqual([width, height, drop]);
    }
    if (c.units) {
      const sorted = (us: string[][]) => us.map((u) => [...u].sort()).sort((a, b) => a[0]!.localeCompare(b[0]!));
      expect(sorted(input.units)).toEqual(sorted(c.units));
    }
  });
});
