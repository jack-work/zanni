import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { layoutInput } from "../src/tree/families";

interface Case {
  readonly name: string;
  readonly card: { width: number; height: number };
  readonly gap: number;
  readonly nodes: { id: string; gen: number }[];
  readonly edges: [string, string][];
  readonly couples: [string, string][];
  readonly rows: Record<string, number>;
  readonly strokes: string[];
  readonly joins: number;
}

const strati = createRequire(import.meta.url)("../../assets/strati/strati.js");
const { cases } = JSON.parse(readFileSync("test/fixtures/tree-rows.json", "utf8")) as { cases: Case[] };

describe("the family tree seats rows by lineage", () => {
  it.each(cases)("$name", ({ card, gap, nodes, edges, couples, rows, strokes, joins }) => {
    const input = layoutInput(nodes, edges, couples, card, gap);
    const laid = strati.layout(input.graph, input.options) as {
      nodes: { id: string; y: number }[];
      edges: { from: string; to: string }[];
      joins: unknown[];
    };
    expect(laid.edges.map((e) => e.from + " > " + e.to).sort()).toEqual(strokes);
    expect(laid.joins.length).toBe(joins);
    const ys = [...new Set(laid.nodes.map((n) => n.y))].sort((a, b) => a - b);
    expect(Object.fromEntries(laid.nodes.map((n) => [n.id, ys.indexOf(n.y) + 1]))).toEqual(rows);
  });
});
