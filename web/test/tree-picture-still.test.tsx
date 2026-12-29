import { cleanup, render } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import TreePicture from "../../packages/react/src/tree-picture";
import { nestItems, type TreeItem } from "../../packages/react/src/tree-source";

const media = window.matchMedia;
const watcher = globalThis.ResizeObserver;
beforeAll(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
  globalThis.ResizeObserver = window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);
afterAll(() => {
  window.matchMedia = media;
  globalThis.ResizeObserver = window.ResizeObserver = watcher;
});

const item = (id: string, parent?: string, word = "new"): TreeItem => ({ id, title: "Card " + id, state: { word, tone: "idle" }, ...(parent && { parent }) });
const mill = [item("mill"), item("wheel", "mill"), item("stone", "mill"), item("sack", "stone")];
const never = () => {};
const picture = (items: readonly TreeItem[], chosen?: string) => <TreePicture roots={nestItems(items)} label="The mill" chosen={chosen} open={() => true} onToggle={never} onChoose={never} />;

const cases: [string, readonly TreeItem[], string | undefined, { cards: boolean; lines: boolean }][] = [
  ["the same tree again", mill.map((i) => ({ ...i })), undefined, { cards: false, lines: false }],
  ["another state on one card", mill.map((i) => (i.id === "sack" ? item("sack", "stone", "done") : i)), undefined, { cards: true, lines: false }],
  ["another card chosen", mill, "stone", { cards: true, lines: true }],
  ["a card more", [...mill, item("rope", "mill")], undefined, { cards: true, lines: true }],
];

it.each(cases)("%s: keeps every card and line, and writes only what differs", (_name, items, chosen, writes) => {
  const { container, rerender } = render(picture(mill));
  const cards = [...container.querySelectorAll(".ordine-scene .ordine-node")];
  const lines = [...container.querySelectorAll(".ordine-lines path")];
  expect([cards.length, lines.length]).toEqual([4, 8]);
  const watch = new MutationObserver(never);
  watch.observe(container.querySelector(".ordine-scene")!, { subtree: true, childList: true, attributes: true, characterData: true });
  rerender(picture(items, chosen));
  const written = watch.takeRecords().map((m) => !!(m.target as Element).closest?.(".ordine-lines"));
  watch.disconnect();
  expect({ cards: written.includes(false), lines: written.includes(true) }).toEqual(writes);
  for (const el of [...cards, ...lines]) expect(container.contains(el)).toBe(true);
  expect(container.querySelectorAll(".ordine-scene .ordine-node").length).toBe(items.length);
});
