import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const src = resolve(import.meta.dirname, "../../../packages/react/src");
const assets = resolve(import.meta.dirname, "../../../assets");

const BOUND = ["jotai", "speech"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? (BOUND.includes(n) ? [] : files(p)) : /\.(ts|tsx)$/.test(n) && !BOUND.includes(n.replace(/\.ts$/, "")) ? [p] : [];
  });
}

describe("the package boundary", () => {
  it("the root entry never reaches for jotai, figaro-forms values (bar the glyph table) or the app", () => {
    const bad = files(src).filter((f) => /from "(jotai|figaro-forms)[^"]*"/.test(readFileSync(f, "utf8").replace(/import type [^;]*;/g, "").replace(/from "figaro-forms\/glyphs"/g, "")) || /from "\.\/(jotai|speech)/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });

  it("the speech entry stands alone: nothing it reaches, types included, is outside packages/react/src/speech and zanni's assets", () => {
    const seen = new Map<string, string[]>();
    const walk = (file: string) => {
      if (seen.has(file)) return;
      const wanted = [...readFileSync(file, "utf8").matchAll(/\bfrom "([^"]+)"|\bimport\(?\s*"([^"]+)"/g)].map((m) => m[1] ?? m[2]!);
      seen.set(file, wanted);
      for (const name of wanted.filter((n) => n.startsWith(".") && !n.includes("/assets/"))) walk(resolve(file, "..", name + ".ts"));
    };
    walk(join(src, "speech.ts"));
    const own = [...seen.keys()].map((f) => relative(src, f)).sort();
    expect(own).toEqual(["speech.ts", ...readdirSync(join(src, "speech")).map((n) => "speech/" + n)].sort());
    const foreign = [...seen].flatMap(([file, names]) => names.map((n) => (n.startsWith(".") ? relative(assets, resolve(file, "..", n)) : n))).filter((n) => /^[^.]/.test(n));
    expect(foreign.sort()).toEqual(["figchat/pcm-worklet.js?url", "voce/voce.js"]);
  });

  it("the speech page takes its parts from zanni-react/speech and knows no figaro", () => {
    const page = resolve(src, "../../../web/src/speech");
    const names = files(page).flatMap((f) => [...readFileSync(f, "utf8").matchAll(/\bfrom "([^."][^"]*)"/g)].map((m) => m[1]!));
    expect([...new Set(names)].sort()).toEqual(["react", "react-dom/client", "zanni-react/speech"]);
  });
});
