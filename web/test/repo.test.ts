import { describe, expect, it } from "vitest";
import { baseOf, headOf, isSpan, mayBeCalled, meantBy, parseRepo, repoHash, saidFor, shortName, spanOf } from "../src/repo/address";
import { RepoCalls, overHttp, type Tree } from "../src/repo/calls";
import { diffRows, onlyNear, type Row } from "../src/repo/lines";
import { theMill } from "../src/repo/mill";
import { ROOT, changesTree, filesTree } from "../src/repo/repo-tree";

const shown = (rows: readonly Row[]) => rows.map((r) => ({ same: " ", add: "+", del: "-", gap: "~" })[r.kind] + r.text);

describe("the address of a repository", () => {
  it.each([
    ["", "", ""],
    ["mill", "", ""],
    ["mill", spanOf("main", "lane/brake"), "file:src/a b.ts"],
  ])("comes back as it went: %s %s %s", (id, at, node) => {
    expect(parseRepo(repoHash(id, at, node))).toEqual({ id, at, node });
  });

  it.each([
    ["#/repo/mill/refs/scratch/lane/brake", "refs/scratch/lane/brake", ""],
    ["#/repo/mill/refs%2Fdev%2Fbrake/file%3Asrc%2Fa.ts", "refs/dev/brake", "file:src/a.ts"],
    ["#/repo/mill/lane/repo/file:src/a.ts", "lane/repo", "file:src/a.ts"],
    ["#/repo/mill/main...lane/brake/top:", "main...lane/brake", "top:"],
    ["#/repo/mill/files:lane/brake/", "files:lane/brake", ""],
  ])("takes a name with its slashes as written: %s", (hash, at, node) => {
    expect(parseRepo(hash)).toEqual({ id: "mill", at, node });
    expect(parseRepo(repoHash("mill", at, node))).toEqual({ id: "mill", at, node });
  });

  it.each([
    ["lane/brake", "main...lane/brake"],
    ["main", "main"],
    ["files:lane/brake", "lane/brake"],
    ["lane/scales...lane/brake", "lane/scales...lane/brake"],
  ])("reads %s as %s, and writes it so", (said, meant) => {
    expect(meantBy(said, "main")).toBe(meant);
    expect(saidFor(meant, "main")).toBe(said);
  });

  it("looks for a bare lane where lanes lie, and names it short", () => {
    expect(mayBeCalled("brake")).toEqual(["refs/scratch/lane/brake", "refs/scratch/brake", "refs/dev/brake"]);
    expect(mayBeCalled("refs/dev/brake")).toEqual([]);
    expect(["refs/scratch/lane/brake", "refs/dev/brake", "main"].map(shortName)).toEqual(["lane/brake", "dev/brake", "main"]);
  });

  it("leaves the addresses of the tree alone, and tells a span from a branch", () => {
    expect(parseRepo("#/local/all")).toBeUndefined();
    expect([isSpan("lane/a"), headOf("lane/a"), baseOf("lane/a")]).toEqual([false, "lane/a", ""]);
    expect([isSpan("main...lane/a"), headOf("main...lane/a"), baseOf("main...lane/a")]).toEqual([true, "lane/a", "main"]);
  });
});

describe("a file, before and after", () => {
  it.each([
    ["one line changed", "a\nb\nc\n", "a\nx\nc\n", [" a", "-b", "+x", " c"]],
    ["new", "", "a\nb\n", ["+a", "+b"]],
    ["removed", "a\n", "", ["-a"]],
    ["a line moved", "a\nb\nc\n", "b\nc\na\n", ["-a", " b", " c", "+a"]],
    ["the last line without its end", "a\nb", "a\nb\n", [" a", " b"]],
  ])("%s", (_name, before, after, rows) => {
    expect(shown(diffRows(before, after))).toEqual(rows);
  });

  it("holds every line of both sides once and in order, on made-up files", () => {
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 300; i++) {
      const [a, b] = [0, 1].map(() => Array.from({ length: next(30) }, () => "l" + next(6)));
      const rows = diffRows(a!.map((l) => l + "\n").join(""), b!.map((l) => l + "\n").join(""));
      expect(rows.filter((r) => r.kind !== "add").map((r) => r.text)).toEqual(a);
      expect(rows.filter((r) => r.kind !== "del").map((r) => r.text)).toEqual(b);
      expect(rows.flatMap((r) => r.before ?? [])).toEqual(a!.map((_, k) => k + 1));
      expect(rows.flatMap((r) => r.after ?? [])).toEqual(b!.map((_, k) => k + 1));
    }
  });

  it("folds what is the same, away from the change", () => {
    const lines = Array.from({ length: 20 }, (_, i) => "l" + i);
    const after = lines.map((l) => (l === "l10" ? "new" : l));
    expect(shown(onlyNear(diffRows(lines.join("\n"), after.join("\n"))))).toEqual(["~7 lines the same", " l7", " l8", " l9", "-l10", "+new", " l11", " l12", " l13", "~6 lines the same"]);
  });
});

describe("a repository as a tree", () => {
  const tree: Tree = { sha: "0", entries: ["a.md", "deep/down/here/x.ts", "src/b.ts", "src/in/c.ts"].map((path) => ({ path, size: 1500 })) };

  it("has a card per folder at the top, folders with one way down in one step, and the loose files last", () => {
    const nodes = filesTree("mill", "main", tree);
    expect(nodes.map((n) => [n.parent, n.title, n.who ?? ""])).toEqual([
      [undefined, "mill", ""],
      [ROOT, "deep/down/here/", "1"],
      ["dir:deep/down/here", "x.ts", "2 kB"],
      [ROOT, "src/", "2"],
      ["dir:src", "in/", "1"],
      ["dir:src/in", "c.ts", "2 kB"],
      ["dir:src", "b.ts", "2 kB"],
      [ROOT, "at the top", "1"],
      ["dir:", "a.md", "2 kB"],
    ]);
  });

  it("shows a branch by its changed files alone, with what was done to each", async () => {
    const calls = new RepoCalls(theMill);
    const span = await calls.span("mill", "main...lane/brake");
    const files = changesTree("lane/brake", "main", span).filter((n) => n.face?.kind === "file");
    expect(files.map((n) => [n.id.slice(5), n.state.word, n.who])).toContainEqual(["docs/rules/by-night.md", "renamed", "renamed"]);
    expect(files.map((n) => n.id.slice(5))).toEqual(expect.arrayContaining(["src/sacks/tie.ts", "src/wheel/water.ts"]));
    expect(files).toHaveLength(7);
  });
});

describe("the calls", () => {
  it("asks once for the same thing, and again after a failure", async () => {
    let asked: string[] = [];
    let down = true;
    const calls = new RepoCalls(async (path) => {
      asked.push(path);
      if (down) throw new Error("down");
      return { path };
    });
    await expect(calls.file("mill", "main", "a b.ts")).rejects.toThrow("down");
    down = false;
    await Promise.all([calls.file("mill", "main", "a b.ts"), calls.file("mill", "main", "a b.ts")]);
    expect(asked).toEqual(Array(2).fill("r/mill/file?rev=main&path=a+b.ts"));
  });

  it.each([
    [401, "signed out"],
    [404, "closed to you"],
    [500, "No answer (500)"],
  ])("says a %i in words", async (status, words) => {
    const before = globalThis.fetch;
    globalThis.fetch = (async () => new Response("", { status })) as typeof fetch;
    await expect(overHttp("repo/")("repos")).rejects.toThrow(words);
    globalThis.fetch = before;
  });

  it("takes keel's null for an empty list", async () => {
    const calls = new RepoCalls(async () => ({ files: null, entries: null, refs: null }));
    expect((await calls.span("mill", "a...b")).files).toEqual([]);
    expect((await calls.tree("mill", "a")).entries).toEqual([]);
    expect((await calls.refs("mill")).refs).toEqual([]);
  });

  it("asks a real address, and reads a sign-in page in the way as signed out", async () => {
    const before = globalThis.fetch;
    const asked: string[] = [];
    globalThis.fetch = (async (url: string) => {
      asked.push(url);
      return { ok: false, status: 0, type: "opaqueredirect" };
    }) as unknown as typeof fetch;
    const calls = new RepoCalls(overHttp("/repo/api"));
    await expect(calls.span("jack-zanni", "master...lane/a")).rejects.toThrow("signed out");
    expect(asked).toEqual(["/repo/api/r/jack-zanni/span?span=master...lane%2Fa"]);
    globalThis.fetch = before;
  });
});
