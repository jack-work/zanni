import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderSite } from "../../bin/tree-site.mjs";
import type { TreeView } from "../src/tree/auth";
import { bootTrees } from "../src/tree/switch";
import { livingDetailOf, sha256, type Privacy, type TreeSource } from "../src/tree/trees";

interface Card {
  readonly name: string;
  readonly doc: unknown;
  readonly same?: unknown;
  readonly livingDetail: boolean;
  readonly person: string;
  readonly shown: [string, string][];
  readonly markup?: string;
}

const fx = JSON.parse(readFileSync("test/fixtures/tree-aka.json", "utf8")) as {
  cards: Card[];
  refused: { name: string; doc: unknown; error: string }[];
  privacy: { name: string; privacy: Privacy; livingDetail: boolean }[];
  switch: {
    doc: unknown;
    rows: { name: string; privacy: Privacy; person: string; shown: [string, string][] }[];
  };
};

const page = (doc: unknown, livingDetail: boolean) =>
  new DOMParser().parseFromString(renderSite(doc, { asOf: 2026, livingDetail }).body, "text/html");

function card(doc: unknown, livingDetail: boolean, person: string): Element {
  const site = renderSite(doc, { asOf: 2026, livingDetail });
  const id = site.ids.get(person)!;
  return page(doc, livingDetail).getElementById(id)!;
}

describe("a person's card lists their other spellings", () => {
  it.each(fx.cards)("$name", (c) => {
    const el = card(c.doc, c.livingDetail, c.person);
    const items = [...el.querySelectorAll(".card-aka li")].map((li) => [
      li.querySelector(".card-aka-name")!.textContent,
      li.querySelector(".card-aka-source")!.textContent,
    ]);
    expect(items).toEqual(c.shown);
    expect(el.querySelector(".card-aka dt")?.textContent ?? null).toBe(c.shown.length ? "Also known as" : null);
    for (const [name, source] of items) {
      expect(name).toBe(name!.normalize("NFC"));
      expect(source).toBe(source!.normalize("NFC"));
    }
    if (c.markup) expect(renderSite(c.doc, { asOf: 2026, livingDetail: c.livingDetail }).body).toContain(c.markup);
    if (c.same) expect(card(c.same, c.livingDetail, c.person).outerHTML).toBe(el.outerHTML);
  });
});

describe("the generator refuses spellings that break the shape", () => {
  it.each(fx.refused)("$name", (c) => {
    expect(() => renderSite(c.doc, { asOf: 2026 })).toThrow(c.error);
  });
});

describe("a tree loaded at runtime is painted with its own privacy", () => {
  it.each(fx.privacy)("$name", (c) => {
    expect(livingDetailOf(c.privacy)).toBe(c.livingDetail);
  });
});

async function throughTheMenu(doc: unknown, privacy: Privacy): Promise<Element[]> {
  const enc = new TextEncoder();
  const bytes = enc.encode(JSON.stringify(doc));
  const sum = await sha256(bytes);
  const data = `/trees/data/c0de.${sum}.json`;
  const index = {
    schema: 1,
    default: "c0de",
    generated: "2026-12-15T00:00:00Z",
    trees: [
      { id: "c0de", label: "Sample", data, sha256: sum, version: 1, updated: "2026-12-15T00:00:00Z", editable: false, privacy },
    ],
  };
  const source: TreeSource = {
    index: async () => enc.encode(JSON.stringify(index)),
    data: async () => bytes,
  };
  document.body.innerHTML = `<header class="tree-head"><h1>Sample</h1></header>`;
  let cards: Element[] = [];
  const view: TreeView = {
    head: document.querySelector(".tree-head"),
    pick: null,
    drawn: null,
    repaint: (_next, painted) => {
      cards = [...painted];
    },
    canonical: false,
    leaveEdit: null,
    redraw: () => {},
  };
  await bootTrees(view, { pageTree: null, family: null, source });
  for (let i = 0; i < 50 && cards.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
  return cards;
}

describe("a tree chosen in the menu paints spellings by that tree's privacy", () => {
  it.each(fx.switch.rows)("$name", async (c) => {
    const cards = await throughTheMenu(fx.switch.doc, c.privacy);
    const card = cards.find((el) => el.querySelector("h2")?.textContent === c.person);
    expect(card).toBeDefined();
    const items = [...card!.querySelectorAll(".card-aka li")].map((li) => [
      li.querySelector(".card-aka-name")!.textContent,
      li.querySelector(".card-aka-source")!.textContent,
    ]);
    expect(items).toEqual(c.shown);
  });
});
