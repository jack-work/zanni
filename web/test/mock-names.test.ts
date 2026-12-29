import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const mock = require("../../examples/aria-mock.js") as { create(o: object): any };
const doc = JSON.parse(readFileSync(join(process.cwd(), "test", "fixtures", "mock-names.json"), "utf8")) as {
  world: Record<string, unknown>;
  cases: { name: string; world?: Record<string, unknown>; ref: string; reply?: object; error?: string }[];
};

function follow(ref: string, world: Record<string, unknown> = {}): Promise<{ result?: object; error?: { message: string } }> {
  const core = mock.create({ orders: {}, ...doc.world, ...world });
  return new Promise((resolve) => {
    const conn = core.attach({ text: (t: string) => resolve(JSON.parse(t)) });
    conn.receive(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "figaro.follow", params: { figaro_id: ref } }));
  });
}

describe("the fake endpoint resolves a form by name", () => {
  for (const c of doc.cases) {
    it(c.name, async () => {
      const answer = await follow(c.ref, c.world);
      if (c.reply) expect(answer.result).toEqual(c.reply);
      else expect(answer.error?.message).toContain(c.error);
    });
  }
});
