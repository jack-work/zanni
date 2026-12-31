import type { Get } from "./calls";

const ID = "mill";
const MAIN = "main";
const NOW = 1_798_000_000;

type Files = Readonly<Record<string, string>>;

const part = (name: string, turns: number, extra: readonly string[] = []): string =>
  [
    `import { shaft } from "../shaft";`,
    ``,
    `export interface ${name} {`,
    `  readonly turns: number;`,
    `  readonly load: number;`,
    ...extra.map((line) => "  " + line),
    `}`,
    ``,
    `const MOST = ${turns};`,
    ``,
    `export function turn${name}(at: ${name}, by: number): ${name} {`,
    `  const turns = Math.min(MOST, at.turns + by);`,
    `  shaft.note(turns);`,
    `  return { ...at, turns };`,
    `}`,
    ``,
    `export function rest${name}(at: ${name}): boolean {`,
    `  return at.turns === 0 && at.load === 0;`,
    `}`,
    ``,
  ].join("\n");

const page = (title: string, lines: number): string =>
  "# " +
  title +
  "\n\n" +
  Array.from({ length: lines }, (_, i) => `The ${title} is looked at on day ${i + 1}.`).join("\n") +
  "\n";

const main: Files = {
  "README.md": page("mill", 6),
  "LICENSE": "Made up. Take it.\n",
  "build.sh": "#!/bin/sh\nset -eu\nstone --grind grain/*.sack\n",
  "docs/water.md": page("water", 14),
  "docs/stone.md": page("stone", 40),
  "docs/rules/night.md": page("night", 9),
  "src/shaft.ts": "export const shaft = { note: (turns: number) => void turns };\n",
  "src/wheel/wheel.ts": part("Wheel", 40),
  "src/wheel/paddle.ts": part("Paddle", 12),
  "src/wheel/brake.ts": part("Brake", 3),
  "src/stone/upper.ts": part("Upper", 90),
  "src/stone/lower.ts": part("Lower", 90),
  "src/stone/dress/furrow.ts": part("Furrow", 8),
  "src/sacks/count.ts": part("Count", 500),
  "src/sacks/tie.ts": part("Tie", 1),
  "test/wheel.test.ts": page("test of the wheel", 25),
  "test/stone.test.ts": page("test of the stone", 25),
  "tools/grease/pot.ts": part("Pot", 2),
};

const { "src/sacks/tie.ts": _tie, "docs/rules/night.md": night, ...rest } = main;

const branches: Readonly<Record<string, { files: Files; subject: string; age: number }>> = {
  [MAIN]: { files: main, subject: "the mill, as it stands", age: 86400 },
  "lane/brake": {
    subject: "wheel: the brake holds when the water rises",
    age: 5400,
    files: {
      ...rest,
      "docs/rules/by-night.md": night as string,
      "src/wheel/brake.ts": part("Brake", 5, ["readonly wet: boolean;"]).replace(
        "  shaft.note(turns);",
        "  if (at.wet && by > 0) return { ...at, turns: 0 };\n  shaft.note(turns);",
      ),
      "src/wheel/wheel.ts": part("Wheel", 36),
      "src/wheel/water.ts": part("Water", 200, ["readonly height: number;"]),
      "docs/water.md": page("water", 14).replace("day 7.", "day 7, and after rain."),
      "test/wheel.test.ts": page("test of the wheel", 29),
    },
  },
  "lane/scales": {
    subject: "sacks: weigh before the count",
    age: 200000,
    files: { ...main, "src/sacks/weigh.ts": part("Weigh", 70), "build.sh": "#!/bin/sh\nstone\n" },
  },
};

const shaOf = (branch: string): string =>
  [...(branch + " of the mill, made up")]
    .reduce((n, c, i) => n + (c.charCodeAt(0) * (i + 7)).toString(16), "")
    .padEnd(40, "0")
    .slice(0, 40);

const commitOf = (branch: string) => {
  const { subject = "", age = 0 } = branches[branch] ?? {};
  const sha = shaOf(branch);
  return { sha, short: sha.slice(0, 8), author: "Miller", time: NOW - age, subject };
};

const named = (rev: string | null): string =>
  rev === null || rev === "HEAD"
    ? MAIN
    : (Object.keys(branches).find((b) => b === rev || shaOf(b) === rev) ?? "");

function changes(a: Files, b: Files) {
  const gone = Object.keys(a).filter((path) => !(path in b));
  const moved = new Map<string, string>();
  for (const path of Object.keys(b)) {
    const from = path in a ? undefined : gone.find((old) => a[old] === b[path]);
    if (from) moved.set(path, from);
  }
  const lines = (text = ""): string[] => text.split("\n").filter(Boolean);
  const less = (x: string[], y: string[]): number => x.filter((line) => !y.includes(line)).length;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((path) => a[path] !== b[path] && ![...moved.values()].includes(path))
    .sort()
    .map((path) => ({
      path,
      status: moved.has(path) ? "R" : path in a ? (path in b ? "M" : "D") : "A",
      additions: moved.has(path) ? 0 : less(lines(b[path]), lines(a[path])),
      deletions: moved.has(path) ? 0 : less(lines(a[path]), lines(b[path])),
      binary: false,
      ...(moved.has(path) && { renamedFrom: moved.get(path) }),
    }));
}

function answer(call: string, query: URLSearchParams): unknown {
  const [base = "", head = ""] = (query.get("span") ?? "").split("...").map(named);
  if (query.has("span") && !(branches[base] && branches[head])) return undefined;
  const [a, b] = [branches[base]?.files ?? {}, branches[head]?.files ?? {}];
  const path = query.get("path") ?? "";
  if (call === "span")
    return { base: commitOf(base), head: commitOf(head), count: 3, files: changes(a, b) };
  if (call === "diff") {
    const before = a[query.get("from") ?? path] ?? "";
    return { path, before, after: b[path] ?? "", binary: false };
  }
  if (call === "refs") {
    const refs = Object.keys(branches).map((name) => ({
      name,
      kind: "branch",
      sha: shaOf(name),
      subject: branches[name]?.subject,
      time: commitOf(name).time,
    }));
    return { branch: MAIN, head: shaOf(MAIN), refs };
  }
  const at = named(query.get("rev"));
  const files = branches[at]?.files;
  if (!files) return undefined;
  const entries = Object.keys(files).sort();
  if (call === "tree")
    return {
      sha: shaOf(at),
      commit: commitOf(at),
      entries: entries.map((p) => ({ path: p, size: (files[p] as string).length })),
    };
  const text = files[path];
  return text === undefined ? undefined : { path, size: text.length, kind: "code", text };
}

export const theMill: Get = async (asked) => {
  await new Promise((done) => setTimeout(done, 150));
  if (asked === "repos")
    return [{ id: ID, title: "mill", branch: MAIN, head: shaOf(MAIN) }];
  const url = new URL(asked, "http://mill.invalid/");
  const [, repo, call = ""] = url.pathname.slice(1).split("/");
  const got = repo === ID ? answer(call, url.searchParams) : undefined;
  if (got === undefined) throw new Error("It is not here, or it is closed to you.");
  return got;
};
