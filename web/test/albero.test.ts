import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { beforeAll, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const albero = require("../../assets/albero/albero.js") as {
  mount(doc: Document, options?: object): any;
  reframe(change: object): string;
};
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

interface FitCase {
  readonly name: string;
  readonly viewport: { width: number; height: number };
  readonly options: Record<string, number | string | object>;
  readonly media?: Record<string, boolean>;
  readonly graph: { width: number; height: number; groups?: object[]; labels?: object[]; nodes: { id: string; x: number; y: number; width: number; height: number }[] };
  readonly opens: { zoom: string; whole: boolean; fill: boolean; bent: boolean; regions: number };
}

interface Size {
  readonly width: number;
  readonly height: number;
}

interface CameraCase {
  readonly name: string;
  readonly change?: Record<string, unknown>;
  readonly mounted?: { from: Size; to: Size };
  readonly camera: "keep" | "fit";
}

const { cards, lines, focus, fit, camera } = JSON.parse(readFileSync("test/fixtures/albero.json", "utf8")) as {
  cards: CardCase[];
  lines: LineCase[];
  focus: FocusCase[];
  fit: FitCase[];
  camera: CameraCase[];
};
const lente = require("../../assets/albero/lente.js") as { create(options?: object): object };

let media: Record<string, boolean> = {};
beforeAll(() => {
  window.matchMedia = ((q: string) => ({ matches: media[q] ?? false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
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

describe("albero's first fit through the lens", () => {
  it.each(fit)("$name", ({ viewport, options, media: matching, graph, opens }) => {
    media = matching ?? {};
    (globalThis as unknown as { lente: unknown }).lente = lente;
    const inset = (options as { inset?: object }).inset;
    const map = albero.mount(document, { ...options, ...(inset ? { inset: () => inset } : {}), lens: lente.create() });
    Object.defineProperty(map.viewport, "clientWidth", { value: viewport.width });
    Object.defineProperty(map.viewport, "clientHeight", { value: viewport.height });
    map.show(graph);
    map.drawCards(null, { node: (box: { id: string }) => map.card({ id: box.id, title: box.id, line: "", onPick: () => {} }, box) });
    map.fit();
    map.bend();
    const camera = /translate\(([-\d.e]+)px, ?([-\d.e]+)px\) scale\(([-\d.e]+)\)/.exec(map.scene.style.transform)!.slice(1).map(Number);
    const [px, py, zoom] = camera as [number, number, number];
    const bent = [...map.cards.children].some((n) => (n as HTMLElement).style.transform !== "");
    const whole = graph.nodes.every((b) => {
      const n = map.cards.querySelector(`[data-role="${b.id}"]`) as HTMLElement;
      const bent = /translate\(([-\d.e]+)px, ?([-\d.e]+)px\) scale\(([-\d.e]+)\)/.exec(n.style.transform);
      const [tx, ty, s] = bent ? bent.slice(1).map(Number) : [0, 0, 1];
      const cx = px + (b.x + b.width / 2 + tx!) * zoom, cy = py + (b.y + b.height / 2 + ty!) * zoom;
      const hx = (b.width / 2) * s! * zoom, hy = (b.height / 2) * s! * zoom;
      return cx - hx >= 0 && cx + hx <= viewport.width && cy - hy >= 0 && cy + hy <= viewport.height - ((inset as { bottom?: number } | undefined)?.bottom ?? 0);
    });
    const scene = map.scene.firstElementChild as HTMLElement;
    const regions = [...scene.children].filter((n) => (n as HTMLElement).style.transform !== "").length;
    expect({ zoom: map.controls[1].textContent, whole, fill: map.viewport.classList.contains("ordine-fill"), bent, regions }).toEqual(opens);
    map.detach();
  });
});

describe("albero keeps or refits the camera after a change", () => {
  it.each(camera)("$name", ({ change, mounted, camera: want }) => {
    if (change) {
      expect(albero.reframe(change)).toBe(want);
      return;
    }
    const seen: (() => void)[] = [];
    (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      constructor(fn: () => void) { seen.push(fn); }
      observe() {}
      disconnect() {}
    };
    let size = mounted!.from;
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = ((fn: FrameRequestCallback) => { fn(0); return 1; }) as typeof raf;
    const map = albero.mount(document, { fill: true, minFit: 0.5, wholeFit: 0.2 });
    Object.defineProperty(map.viewport, "clientWidth", { get: () => size.width });
    Object.defineProperty(map.viewport, "clientHeight", { get: () => size.height });
    const nodes = [0, 1, 2, 3].map((i) => ({ id: "c0de-" + i, kind: "lead", x: i * 260, y: i * 200, width: 236, height: 164 }));
    map.show({ width: 1040, height: 800, nodes, edges: [], segments: [], junctions: [], groups: [], labels: [] });
    map.drawCards(null, { node: (box: { id: string }) => map.card({ id: box.id, title: box.id, line: "", onPick: () => {} }, box) });
    seen.forEach((fn) => fn());
    const before = map.scene.style.transform;
    size = mounted!.to;
    seen.forEach((fn) => fn());
    expect(map.scene.style.transform === before ? "keep" : "fit").toBe(want);
    map.detach();
    window.requestAnimationFrame = raf;
  });
});
