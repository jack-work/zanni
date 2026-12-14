import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { renderSite } from "../../bin/tree-site.mjs";

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sources(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

const SINKS =
  /dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|document\.write|new Function|\beval\(|parseFromString|createContextualFragment/g;

const PARSES_GENERATOR_HTML = { file: "src/tree/paint.ts", sink: "parseFromString", count: 1 };
const RENDERS_KATEX_MATHML = {
  file: "../packages/react/src/math.tsx", sink: "dangerouslySetInnerHTML", count: 1,
};

it("only the tree page's one parse of the generator's page and bounded KaTeX output use parsing sinks", () => {
  const roots = [join(import.meta.dirname, "..", "src"), join(import.meta.dirname, "..", "..", "packages", "react", "src")];
  const hits = roots.flatMap(sources).flatMap((p) =>
    [...readFileSync(p, "utf8").matchAll(SINKS)].map((m) => `${relative(join(import.meta.dirname, ".."), p)}: ${m[0]}`),
  );
  const exceptions = [PARSES_GENERATOR_HTML, RENDERS_KATEX_MATHML];
  const allowed = exceptions.map(x => `${x.file}: ${x.sink}`);
  expect(hits.filter(h => !allowed.includes(h))).toEqual([]);
  for (const x of exceptions) {
    expect(hits.filter(h => h === `${x.file}: ${x.sink}`)).toHaveLength(x.count);
  }
});

describe("the generator's page, parsed as the editor parses it, carries hostile text only as text", () => {
  const fx = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "tree-edit", "hostile.json"), "utf8")) as {
    payloads: string[];
    title: string;
    doc: unknown;
    elements: string[];
  };
  const site = renderSite(fx.doc, { asOf: 2026, livingDetail: true, title: fx.title });
  const page = new DOMParser().parseFromString(site.body, "text/html");
  const all = [...page.body.querySelectorAll("*")];
  it("writes only the generator's own elements", () => {
    expect([...new Set(all.map((n) => n.localName))].filter((t) => !fx.elements.includes(t))).toEqual([]);
  });
  it("writes no handler and no script but the JSON island", () => {
    expect(all.flatMap((n) => [...n.attributes].map((a) => a.name)).filter((a) => a.startsWith("on"))).toEqual([]);
    expect(all.filter((n) => n.localName === "script").map((n) => n.getAttribute("type"))).toEqual(["application/json"]);
    expect(all.filter((n) => n.localName === "a").every((n) => n.getAttribute("href")?.startsWith("#"))).toBe(true);
  });
  for (const payload of fx.payloads.filter((x) => /[<"']/.test(x)))
    it(`keeps ${JSON.stringify(payload)} as text`, () => {
      expect(page.body.textContent).toContain(payload.replace(/&lt;/g, "<").replace(/&gt;/g, ">") === payload ? payload : payload);
    });
});

it("the check can fail: a planted sink is found", () => {
  const found = (text: string) => new RegExp(SINKS.source).test(text);
  expect(found("el.insertAdjacentHTML('beforeend', x)")).toBe(true);
  expect(found("<div dangerouslySetInnerHTML={{ __html: x }} />")).toBe(true);
  expect(found("new DOMParser().parseFromString(html, 'text/html')")).toBe(true);
  expect(found("range.createContextualFragment(html)")).toBe(true);
});
