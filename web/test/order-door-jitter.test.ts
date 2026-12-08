import { afterAll, expect, it } from "vitest";
import { fixtureGraph } from "./support/order-door";

const real = globalThis.setTimeout;
let seed = 1;
const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
(globalThis as { setTimeout: unknown }).setTimeout = (f: () => void, ms?: number) => real(f, (ms ?? 0) + Math.floor(next() * 40));
afterAll(() => {
  globalThis.setTimeout = real;
});

it("builds the graph from the page that has every queue read, when the door's timers fire out of order", async () => {
  for (const s of [1, 5, 7, 8]) {
    seed = s;
    const g = await fixtureGraph();
    expect(g.nodes.map((n) => n.label)).toContain("Widget Work");
  }
}, 60000);
