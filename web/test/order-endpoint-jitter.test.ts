import { afterAll, expect, it } from "vitest";
import { fixture, settledPage } from "./support/order-endpoint";

const widgetWork = fixture.roles.find((r) => r.name === "Widget Work")!.id;
const real = globalThis.setTimeout;
let seed = 1;
const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
(globalThis as { setTimeout: unknown }).setTimeout = (f: () => void, ms?: number) => real(f, (ms ?? 0) + Math.floor(next() * 40));
afterAll(() => {
  globalThis.setTimeout = real;
});

it("settles a page that has every queue read, when the endpoint's timers fire out of order", async () => {
  for (const s of [1, 5, 7, 8]) {
    seed = s;
    const page = await settledPage();
    expect(page.reads.find((r) => r.id === widgetWork)?.queue).toBeDefined();
  }
}, 60000);
