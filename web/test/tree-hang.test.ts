import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hangFromCouples, type Box, type Edge } from "../src/tree/hang";

interface Case {
  readonly name: string;
  readonly nodes: Box[];
  readonly edges: Edge[];
  readonly couples: [string, string][];
  readonly hung: Record<string, { from: string; start: { x: number; y: number } }[]>;
}

const { cases } = JSON.parse(readFileSync("test/fixtures/tree-hang.json", "utf8")) as { cases: Case[] };

describe("the family tree hangs each child from its own parents", () => {
  it.each(cases)("$name", ({ nodes, edges, couples, hung }) => {
    const out = hangFromCouples(nodes, edges, couples);
    const got: Record<string, { from: string; start: { x: number; y: number } }[]> = {};
    for (const e of out) (got[e.to] ??= []).push({ from: e.from, start: { x: e.points[0]!.x, y: e.points[0]!.y } });
    expect(got).toEqual(hung);
  });
});
