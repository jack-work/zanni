import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const roots = ["test/fixtures", "../test/wave1/fixtures"];
const sources = ["test", "../test"];
const banned: [string, RegExp][] = [
  ["a home directory", /\/home\/|\/Users\//],
  ["an email address", /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.(com|info|org|net|dev|io)\b/],
  ["the owner's name", /gluck/i],
  ["a deployed host", /\bkelliher\.(dev|info)\b/i],
];

const inventedPrefixes = ["c0de", "c0ffee", "7e1a", "feedface", "deadbeef", "abcdef", "0123456789"];
const idLike = /(?<![0-9A-Za-z])((?:%40|@)?)([0-9a-f]{8,40})(?![0-9A-Za-z])/g;
const markedSynthetic = new Set(["test/fixtures/find/corpus.json"]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (path.endsWith("/fuzz") || path.endsWith("/node_modules")) return [];
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

function realLookingIds(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(idLike)) {
    const [, mark, run] = m as unknown as [string, string, string];
    if (!mark && !/[a-f]/.test(run)) continue;
    if (/^(.)\1+$/.test(run)) continue;
    if (inventedPrefixes.some((p) => run.startsWith(p))) continue;
    out.push(mark + run);
  }
  return out;
}

describe("fixtures never come from a real store", () => {
  for (const path of roots.flatMap(files)) {
    it(path, () => {
      const text = readFileSync(path, "utf8");
      for (const [what, re] of banned) expect(re.test(text), path + " carries " + what).toBe(false);
    });
  }

  it("the find corpus says it is synthetic", () => {
    expect(JSON.parse(readFileSync("test/fixtures/find/corpus.json", "utf8")).synthetic).toBe(true);
  });

  it("the order queue says it is a sample and keeps to sample lanes", () => {
    for (const path of ["test/fixtures/orders.json", "../test/wave1/fixtures/orders.json"]) {
      const form = JSON.parse(readFileSync(path, "utf8")) as { name: string; orders: Record<string, { lane: string }> };
      expect(form.name, path).toBe("sample-orders");
      for (const [slug, order] of Object.entries(form.orders)) expect(order.lane.startsWith("fleet.lane.sample."), path + " " + slug).toBe(true);
    }
  });
});

describe("ids in fixtures and tests are invented ones", () => {
  it("the check itself tells an invented id from a real-looking one", () => {
    expect(realLookingIds('{"id": "c0de0001c0de0001c0de0001c0de0001", "at": "@c0de0099", "n": 1795633852694}')).toEqual([]);
    expect(realLookingIds("@4f6f2a1b and 0721c22bfa86d935d17748d782523ba3 and %4096447a61")).toEqual(["@4f6f2a1b", "0721c22bfa86d935d17748d782523ba3", "%4096447a61"]);
  });

  for (const path of [...roots, ...sources].flatMap(files)) {
    if (markedSynthetic.has(path) || !/\.(json|txt|ansi|js|py|ts|tsx)$/.test(path) || path.endsWith("fixtures-synthetic.test.ts")) continue;
    it(path, () => {
      expect(realLookingIds(readFileSync(path, "utf8")), path + " carries ids that do not start with an invented prefix").toEqual([]);
    });
  }
});

describe("examples name no real home or address", () => {
  const all = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (path.endsWith("/node_modules")) return [];
      return statSync(path).isDirectory() ? all(path) : [path];
    });
  for (const path of all("../examples")) {
    if (!/\.(json|js|py|ts|html)$/.test(path)) continue;
    it(path, () => {
      const text = readFileSync(path, "utf8");
      for (const [what, re] of banned.slice(0, 2)) expect(re.test(text), path + " carries " + what).toBe(false);
    });
  }
});

const publicSources = ["src", "gallery", "../packages/react/src", "../docs", "../examples"];
const formIdLike = /(?<![0-9A-Za-z])((?:%40|@)[0-9a-f]{8,40}|[0-9a-f]{32})(?![0-9A-Za-z])/g;
const liveForms: Record<string, RegExp> = {
  "../packages/react/src/jotai/state/asks.ts": /^export const ASKS_FORM = "@[0-9a-f]{32}";$/m,
  "src/order/answers.ts": /^export const ANSWERS_FORM = "@[0-9a-f]{32}";$/m,
};

function realLookingFormIds(text: string): string[] {
  return [...text.matchAll(formIdLike)].map((m) => m[1]!).filter((id) => !inventedPrefixes.some((p) => id.replace(/^(%40|@)/, "").startsWith(p)));
}

describe("public source names no real form, but for the two the pages read", () => {
  it("the check tells a form id from an invented one and from a commit", () => {
    expect(realLookingFormIds('"@c0ffee00c0ffee00c0ffee00c0ffee00" d6056cd41c54c988a1277665f6e8149c23b736a5 #1f2335')).toEqual([]);
    expect(realLookingFormIds("@4f6f2a1b and 0721c22bfa86d935d17748d782523ba3 and %4096447a61")).toEqual(["@4f6f2a1b", "0721c22bfa86d935d17748d782523ba3", "%4096447a61"]);
  });

  for (const path of publicSources.flatMap(files)) {
    if (!/\.(json|js|ts|tsx|md|html|css)$/.test(path)) continue;
    it(path, () => {
      const text = readFileSync(path, "utf8");
      const allowed = liveForms[path];
      const ids = realLookingFormIds(allowed ? text.replace(allowed, "") : text);
      expect(ids, path + " carries a real-looking form id").toEqual([]);
    });
  }

  it("the two live forms are still where the allow list says, one constant each", () => {
    for (const [path, line] of Object.entries(liveForms)) {
      const text = readFileSync(path, "utf8");
      expect(line.test(text), path).toBe(true);
      expect(realLookingFormIds(text), path).toHaveLength(1);
    }
  });
});
