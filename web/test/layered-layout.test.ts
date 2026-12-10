import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { layered, type LayeredCell, type LayeredEdge, type LayeredNode } from "../src/layered/layout";

interface Case {
  readonly name: string;
  readonly heights: Record<string, number>;
  readonly nodes: LayeredNode[];
  readonly edges: LayeredEdge[];
  readonly cells: LayeredCell[];
  readonly layers: string[][];
  readonly centred: [string, [string, string]][];
  readonly leftOfMiddle?: [string, [string, string]][];
}

const { cases } = JSON.parse(readFileSync("test/fixtures/layered-layout.json", "utf8")) as { cases: Case[] };

describe("the layered tree lays out a graph it knows nothing about", () => {
  it.each(cases)("$name", ({ heights, nodes, edges, cells, layers, centred, leftOfMiddle = [] }) => {
    const layout = layered({ nodes, edges, cells }, { height: (n) => heights[n.kind]! });
    const centreY = (id: string): number => layout.boxes.get(id)!.y + layout.boxes.get(id)!.h / 2;
    const centreX = (id: string): number => layout.boxes.get(id)!.x + layout.boxes.get(id)!.w / 2;
    const rows = [...new Set([...layout.boxes.keys()].map(centreY))].sort((a, b) => a - b);
    const drawn = rows.map((y) => [...layout.boxes.keys()].filter((id) => centreY(id) === y).sort((a, b) => centreX(a) - centreX(b)));
    expect(drawn).toEqual(layers);
    for (const [id, [first, last]] of centred) expect(centreX(id)).toBeCloseTo((centreX(first) + centreX(last)) / 2, 6);
    for (const [id, [first, last]] of leftOfMiddle) expect(centreX(id)).toBeLessThan((centreX(first) + centreX(last)) / 2);
    expect(layout.edges.every((e) => layout.boxes.has(e.a) && layout.boxes.has(e.b))).toBe(true);
  });
});
