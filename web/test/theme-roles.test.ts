import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface Row {
  readonly name: string;
  readonly css?: string;
  readonly inline?: string;
  readonly themes: readonly string[];
  readonly optional: readonly string[];
  readonly missing: readonly string[];
}

const { rows, pairs } = JSON.parse(readFileSync("test/fixtures/theme-roles.json", "utf8")) as { rows: Row[]; pairs: [string, string][] };

const declared = (css: string): Set<string> => new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!));

function missing(row: Row): string[] {
  const css = row.inline ?? readFileSync(row.css!, "utf8");
  const own = declared(css);
  const out = new Set<string>();
  for (const [, found, fallback] of css.matchAll(/var\(\s*(--z-[\w-]+|--accent-ink)\s*(,)?/g)) {
    const name = found!;
    if (own.has(name)) continue;
    if (row.optional.includes(name)) {
      if (!fallback) out.add(name);
      continue;
    }
    for (const theme of row.themes) {
      if (!declared(readFileSync(`../assets/v2/z2-theme-${theme}.css`, "utf8")).has(name)) out.add(name);
    }
  }
  for (const [, body] of css.matchAll(/\{([^{}]*)\}/g)) {
    const own = declared(body!);
    for (const [first, second] of pairs) if (own.has(first) && !own.has(second)) out.add(`unpaired ${first}`);
  }
  return [...out].sort();
}

describe("theme roles", () => {
  for (const row of rows) {
    it(row.name, () => {
      expect(missing(row)).toEqual([...row.missing].sort());
    });
  }
});
