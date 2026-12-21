import { describe, expect, it } from "vitest";
import fixture from "./fixtures/handsfree-read.json";
import { rig, type Row } from "./support/handsfree-rig";

describe("hands-free reading, Mute and the drain (fixtures/handsfree-read.json)", () => {
  for (const row of fixture.rows as Row[]) {
    it(row.name, async () => {
      const r = rig(row);
      for (const step of row.steps) await r.run(step);
      const got = r.seen() as Record<string, unknown>;
      const picked = Object.fromEntries(Object.keys(row.expect).map((k) => [k, got[k]]));
      expect(picked).toEqual(row.expect);
    });
  }
});
