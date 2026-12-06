import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../..");

function walk(dir: string, want: RegExp): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === "node_modules" || n === "dist" ? [] : walk(p, want);
    return want.test(n) ? [p] : [];
  });
}

const nodeScripts = readdirSync(join(root, "bin"))
  .map((n) => join(root, "bin", n))
  .filter((p) => readFileSync(p, "utf8").startsWith("#!/usr/bin/env node"));

const shipped = [
  ...walk(join(root, "web/src"), /\.(ts|tsx|css)$/),
  ...walk(join(root, "packages/react/src"), /\.(ts|tsx|css)$/),
  ...walk(join(root, "assets"), /\.(js|css)$/),
  ...nodeScripts,
];

const COMMENT = /^\s*(\/\/|\/\*)/m;

it("ships no comments in web/src, packages/react/src, assets or the node tools in bin", () => {
  expect(shipped.length).toBeGreaterThan(100);
  expect(shipped.filter((p) => COMMENT.test(readFileSync(p, "utf8"))).map((p) => p.slice(root.length + 1))).toEqual([]);
});

it("the check can fail: a planted comment line is found", () => {
  expect(COMMENT.test("a { color: red; }\n  /* why */\n")).toBe(true);
  expect(COMMENT.test("const x = 1;\n// why\n")).toBe(true);
});
