import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { choose, fetchSource, readCapped, readIndex, readTree, SignedOut, type TreeEntry } from "../src/tree/trees";

interface IndexCase {
  readonly name: string;
  readonly index?: unknown;
  readonly raw?: string;
  readonly pad?: number;
  readonly error?: string;
  readonly default?: string;
  readonly ids?: string[];
  readonly label?: string;
}

interface ChooseCase {
  readonly name: string;
  readonly asked: string | null;
  readonly tree: string;
  readonly replace: boolean;
  readonly notice: boolean;
}

interface DataCase {
  readonly name: string;
  readonly body: string;
  readonly sha256: string;
  readonly error?: string;
  readonly lacks?: string;
}

interface CapCase {
  readonly name: string;
  readonly which: "index" | "data";
  readonly bytes: number;
  readonly error?: string;
}

interface SourceCase {
  readonly name: string;
  readonly chunks: number[];
  readonly limit: number;
  readonly length?: number;
  readonly status?: number;
  readonly redirected?: boolean;
  readonly opaque?: boolean;
  readonly signedOut?: boolean;
  readonly bytes?: number;
  readonly error?: string;
  readonly read?: number;
}

const fx = JSON.parse(readFileSync("test/fixtures/tree-index.json", "utf8")) as {
  index: IndexCase[];
  base: unknown;
  choose: ChooseCase[];
  data: DataCase[];
  source: SourceCase[];
  fetch: { redirect: string; credentials: string };
  fetchCap: CapCase[];
};
const enc = (v: unknown) => new TextEncoder().encode(typeof v === "string" ? v : JSON.stringify(v));

describe("the page reads the tree list exactly as contract v1 says", () => {
  it.each(fx.index)("$name", (c: IndexCase) => {
    const list = c.pad ? { ...(c.index as object), pad: "x".repeat(c.pad) } : c.index;
    const bytes = enc(c.raw ?? list);
    if (c.error) {
      expect(() => readIndex(bytes)).toThrow(c.error);
      return;
    }
    const index = readIndex(bytes);
    expect(index.default).toBe(c.default);
    expect(index.trees.map((t) => t.id)).toEqual(c.ids);
    if (c.label) expect(index.trees[1]?.label).toBe(c.label);
  });
});

describe("the page picks the tree the URL asks for", () => {
  const index = readIndex(enc(fx.base));
  it.each(fx.choose)("$name", (c: ChooseCase) => {
    const got = choose(index, c.asked);
    expect(got.tree.id).toBe(c.tree);
    expect(got.replace).toBe(c.replace);
    expect(got.notice != null).toBe(c.notice);
  });
});

describe("the page checks a tree's bytes against its hash before reading them", () => {
  it.each(fx.data)("$name", async (c: DataCase) => {
    const tree = { id: "c0de", label: "Sample", sha256: c.sha256 } as TreeEntry;
    const run = readTree(enc(c.body), tree);
    if (c.error) {
      const err = await run.then(() => null, (e: Error) => e);
      expect(err?.message).toContain(c.error);
      if (c.lacks) expect(err?.message).not.toContain(c.lacks);
    } else expect(await run).toMatchObject({ version: 1 });
  });
});

function answer(c: SourceCase): { res: Response; pulled: () => number } {
  let pulled = 0;
  const left = [...c.chunks];
  const body = new ReadableStream<Uint8Array>({
    pull(ctl) {
      const n = left.shift();
      if (n == null) return ctl.close();
      pulled++;
      ctl.enqueue(new Uint8Array(n));
    },
  }, { highWaterMark: 0 });
  const headers = c.length != null ? { "content-length": String(c.length) } : undefined;
  const res = new Response(body, { status: c.status ?? 200, headers });
  if (c.redirected) Object.defineProperty(res, "redirected", { value: true });
  if (c.opaque) Object.defineProperty(res, "type", { value: "opaqueredirect" });
  return { res, pulled: () => pulled };
}

describe("the page reads no more of an answer than the cap allows", () => {
  it.each(fx.source)("$name", async (c: SourceCase) => {
    const { res, pulled } = answer(c);
    const run = readCapped(res, c.limit, "the answer");
    if (c.error) {
      await expect(run).rejects.toThrow(c.error);
      if (c.signedOut != null) expect(await run.catch((e) => e instanceof SignedOut)).toBe(c.signedOut);
      if (c.read != null) expect(pulled()).toBe(c.read);
    } else expect((await run).byteLength).toBe(c.bytes);
  });
});

describe("the page asks for the list and the trees with its session, without following redirects", () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each(["index", "data"] as const)("%s", async (which) => {
    const seen: RequestInit[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      seen.push(init);
      return new Response("{}");
    });
    await (which === "index" ? fetchSource.index() : fetchSource.data("/trees/data/x.json"));
    expect(seen[0]).toMatchObject(fx.fetch);
  });
});

describe("each fetch is cut at its own cap", () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each(fx.fetchCap)("$name", async (c: CapCase) => {
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array(c.bytes)));
    const run = c.which === "index" ? fetchSource.index() : fetchSource.data("/trees/data/x.json");
    if (c.error) await expect(run).rejects.toThrow(c.error);
    else expect((await run).byteLength).toBe(c.bytes);
  });
});
