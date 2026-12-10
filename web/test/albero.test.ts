import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { beforeAll, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const albero = require("../../assets/albero/albero.js") as { mount(doc: Document, options?: object): any };
const strati = require("../../assets/strati/strati.js") as { mergeSegments(edges: object[]): object[] };
interface CardCase {
  readonly name: string;
  readonly spec: Record<string, any>;
  readonly box: Record<string, any>;
  readonly card: Record<string, any>;
}

interface LineCase {
  readonly name: string;
  readonly selected: string | null;
  readonly graph: Record<string, any>;
  readonly draws: Record<string, number>;
}

interface FocusCase {
  readonly name: string;
  readonly card: string;
  readonly button: string;
  readonly after: { card: string; button: string };
}

const { cards, lines, focus } = JSON.parse(readFileSync("test/fixtures/albero.json", "utf8")) as { cards: CardCase[]; lines: LineCase[]; focus: FocusCase[] };

beforeAll(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} disconnect() {} };
});

const part = (n: Element): string => {
  const tag = n.tagName.toLowerCase();
  const cls = n.getAttribute("class");
  return tag + (cls ? "." + cls : "") + (n.textContent ? ":" + n.textContent : "");
};

describe("albero draws the card a spec asks for", () => {
  it.each(cards)("$name", ({ spec, box, card }) => {
    const map = albero.mount(document);
    const n: HTMLElement = map.card({ ...spec, onPick: () => {}, footer: spec.footer && { ...spec.footer, onToggle: () => {} } }, box);
    expect([...n.classList]).toEqual(card.classes);
    expect(n.dataset.role).toBe(card.role);
    expect({ left: n.style.left, top: n.style.top, width: n.style.width, height: n.style.height }).toEqual(card.style);
    const pick = n.querySelector(".ordine-pick")!;
    expect(pick.getAttribute("aria-pressed")).toBe(card.pressed);
    expect(pick.querySelector(".ordine-name")!.textContent).toBe(spec.title);
    expect([...pick.querySelector(".ordine-rank")!.children].map(part)).toEqual(card.subline);
    expect(pick.querySelector(".ordine-summary")?.textContent ?? null).toBe(card.summary);
    const fold = n.querySelector(".ordine-fold");
    expect(fold && { expanded: fold.getAttribute("aria-expanded"), label: fold.getAttribute("aria-label"), text: fold.lastElementChild!.textContent, tip: fold.getAttribute("data-tip-text") }).toEqual(card.footer);
    map.detach();
  });
});

describe("albero draws a graph's strokes", () => {
  it.each(lines)("$name", ({ graph, selected, draws }) => {
    const map = albero.mount(document);
    map.show({ groups: [], labels: [], ...graph });
    map.drawLines(selected, strati.mergeSegments);
    const count = (cls: string): number => [...map.lines.children].filter((c: Element) => c.getAttribute("class") === cls).length;
    expect(Object.fromEntries(Object.keys(draws).map((k) => [k, count(k)]))).toEqual(draws);
    map.detach();
  });
});

describe("albero keeps keyboard focus on the card it was on when it redraws", () => {
  it.each(focus)("$name", ({ card, button, after }) => {
    const map = albero.mount(document);
    document.body.append(map.viewport);
    const boxes = ["c0de-a", "c0de-b"].map((id, i) => ({ id, kind: "lead", x: 40 + i * 240, y: 40, width: 200, height: 118 }));
    map.show({ width: 600, height: 300, nodes: boxes, edges: [], segments: [], junctions: [], groups: [], labels: [] });
    const draw = { node: (box: { id: string }) => map.card({ id: box.id, title: box.id, line: "", onPick: () => {}, footer: { text: "1", label: "Open " + box.id, onToggle: () => {} } }, box) };
    map.drawCards(null, draw);
    map.cards.querySelector(`[data-role="${card}"] .${button}`)!.focus();
    map.drawCards(null, draw);
    const held = document.activeElement as HTMLElement;
    expect({ card: held.closest<HTMLElement>("[data-role]")?.dataset.role, button: held.className }).toEqual(after);
    map.viewport.remove();
    map.detach();
  });
});
