import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import fixture from "./fixtures/mic-owner.json";

const web = resolve(__dirname, "..");
const repo = resolve(web, "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|tsx|js|mjs|html)$/.test(name) ? [path] : [];
  });
}

const sources = fixture.roots.flatMap((root) => files(resolve(web, root)));

describe("the microphone has one owner (fixtures/mic-owner.json)", () => {
  for (const rule of fixture.rules) {
    it(rule.name, () => {
      const re = new RegExp(rule.pattern, "i");
      const found = sources.filter((path) => re.test(readFileSync(path, "utf8"))).map((path) => relative(repo, path)).sort();
      expect(found.filter((path) => !rule.only.includes(path))).toEqual([]);
      expect(found.length).toBeGreaterThan(0);
    });
  }
});
