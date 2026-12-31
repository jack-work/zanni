import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { wordsOf } from "../src/host";

const doc = readFileSync("../docs/self-host.md", "utf8");
const page = readFileSync("index.html", "utf8");
const cell = (text: string): string => text.trim().replace(/^`(.*)`$/, "$1");
const rows = new Map(
  [...doc.matchAll(/^\| `data-([a-z]+)` \|(.*)\|$/gm)].map((m) => {
    const [shipped = "", absent = "", empty = ""] = m[2]!.split("|").map(cell);
    return [m[1]!, { shipped, absent, empty }];
  }),
);

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((f) => f.isFile() && /\.tsx?$/.test(f.name))
    .map((f) => readFileSync(f.parentPath + "/" + f.name, "utf8"));
const inFig = [
  ...["src/main.tsx", "src/host.ts", "src/order-place.tsx"].map((f) => readFileSync(f, "utf8")),
  ...["src/notify", "src/comedia", "../packages/react/src/jotai"].flatMap(sources),
].join("\n");
const read = new Set(
  [...inFig.matchAll(/said\("([a-z]+)"\)|getAttribute\("data-([a-z]+)"\)|\["data-([a-z]+)", \w+Atom\]/g)].map((m) => m[1] ?? m[2] ?? m[3]!),
);

describe("the table of options in docs/self-host.md", () => {
  it("names every attribute that fig reads, and no other", () => {
    expect([...rows.keys()].sort()).toEqual([...read].sort());
  });

  it("says what is shipped", () => {
    const tag = /<div id="app"[^>]*>/.exec(page)![0];
    const shipped = new Map([...tag.matchAll(/data-([a-z]+)="([^"]*)"/g)].map((m) => [m[1]!, m[2]!]));
    for (const name of shipped.keys()) expect(rows.has(name), name).toBe(true);
    for (const [name, row] of rows) if (name !== "store") expect(row.shipped, name).toBe(shipped.get(name) ?? "absent");
  });

  it("says what is there without an attribute, and that an empty one hides the way", () => {
    const words = wordsOf(document.createElement("div"));
    const had = { store: words.store, endpoint: words.endpoint, audio: words.audioUrl, stt: words.sttUrl, attach: words.attachUrl, picture: words.pictureUrl, otel: words.otel };
    for (const [name, value] of Object.entries(had)) expect(rows.get(name)!.absent, name).toBe(value);
    for (const name of ["store", "endpoint"]) expect(rows.get(name)!.empty, name).toBe(rows.get(name)!.absent);
    for (const name of ["audio", "stt", "attach", "picture", "otel", "notify"]) expect(rows.get(name)!.empty, name).not.toBe(rows.get(name)!.shipped);
  });
});

describe("the rest of docs/self-host.md", () => {
  const policy = (text: string) => text.replace(/connect-src [^;]*;/, "connect-src;");

  it("gives the policy that the browser tests run under, in the headers and in the example", () => {
    const tested = policy(/const csp = "([^"]*)"/.exec(readFileSync("../test/figchat-server.js", "utf8"))![1]!);
    const given = [/^Content-Security-Policy: (.*)$/m, /header Content-Security-Policy "([^"]*)"/].map((re) => policy(re.exec(doc)![1]!));
    expect(given).toEqual([tested, tested]);
  });

  it("names nobody and no machine", () => {
    expect(doc).not.toMatch(/gluck|kelliher|merlin|\bspain\b|@[0-9a-f]{8}/i);
  });
});
