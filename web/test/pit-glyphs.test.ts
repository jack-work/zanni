import { describe, expect, it } from "vitest";
import { glyphs } from "figaro-forms/glyphs";
import { PIT_ROWS } from "../../packages/react/src/jotai/lib/pit-rows";
import spec from "./fixtures/pit-glyphs.json";

const named = glyphs as unknown as Record<string, string>;

describe("the pit's audio rows", () => {
  for (const row of spec.rows) {
    it(`${row.id} wears ${row.glyph}`, () => {
      expect(PIT_ROWS.find((r) => r.id === row.id)!.glyph).toBe(named[row.glyph]);
    });
  }

  it("only hands-free wears the microphone", () => {
    expect(PIT_ROWS.filter((r) => r.glyph === named[spec.mic.glyph]).map((r) => r.id)).toEqual(spec.mic.only);
  });
});
