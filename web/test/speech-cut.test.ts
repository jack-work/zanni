import { describe, expect, it } from "vitest";
import fixture from "./fixtures/speech-cut.json";
import { PART_CHARS, cutText } from "../src/speech/cut";

interface Row {
  readonly name: string;
  readonly text: readonly (string | { readonly of: string; readonly times: number })[];
  readonly sizes?: { readonly first: number; readonly rest: number };
  readonly ends: readonly string[];
}

const written = (row: Row) => row.text.map((t) => (typeof t === "string" ? t : t.of.repeat(t.times))).join("");

describe("cutting a text for the voice (fixtures/speech-cut.json)", () => {
  for (const row of fixture.rows as Row[]) {
    it(row.name, () => {
      const sizes = row.sizes ?? fixture.sizes;
      const text = written(row);
      const parts = cutText(text, sizes);
      expect(parts.map((p, i) => (p.trim().endsWith(row.ends[i] ?? "\0") ? row.ends[i] : p))).toEqual(row.ends);
      if (parts.length) expect(parts.join("")).toBe(text.replace(/\r\n/g, "\n"));
      for (const part of parts) expect(part.trim().length).toBeLessThanOrEqual(sizes.rest);
      for (const part of parts) expect(() => encodeURIComponent(part)).not.toThrow();
    });
  }

  it("keeps a whole book under the service's limit for one part", () => {
    const book = ("The boat went out at noon, and the pier lay empty until dusk. ".repeat(30) + "\n\n").repeat(100);
    const parts = cutText(book);
    expect(parts.join("")).toBe(book);
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(PART_CHARS.rest + 2);
    expect(parts[0]!.length).toBeLessThanOrEqual(PART_CHARS.first);
  });
});
