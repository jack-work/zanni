import { fireEvent, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Stage } from "../src/layered/stage";
import type { Layout } from "../src/layered/layout";
import { layoutOf } from "../src/order/graph-layout";
import { KINDS } from "../src/order/graph-kinds";
import type { Graph } from "../src/order/graph";
import { fixtureGraph } from "./support/order-door";

const { cases } = JSON.parse(readFileSync("test/fixtures/graph-stage-reader.json", "utf8")) as { cases: { name: string; from: "stage" | "node" | null; key: string | null; follows: boolean }[] };

let graph: Graph;
let layout: Layout;
beforeAll(async () => {
  graph = await fixtureGraph();
  layout = layoutOf(graph);
});
afterEach(() => vi.restoreAllMocks());

const rect = (left: number, top: number, width: number, height: number): DOMRect => ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
const on = Object.fromEntries(Object.keys(KINDS).map((k) => [k, true]));

function mount(selected: string) {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  vi.spyOn(window, "scrollBy").mockImplementation(() => {});
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => rect(0, 0, 900, 600));
  vi.spyOn(SVGGElement.prototype, "getBoundingClientRect").mockImplementation(() => rect(1500, 100, 190, 50));
  const props = { graph, on, kinds: KINDS, label: "Order graph", dir: "both" as const, anim: false, onSelect: () => {}, selected };
  const view = render(<Stage {...props} layout={layout} />);
  const grown: Layout = { ...layout, bounds: { ...layout.bounds, w: layout.bounds.w + 40 } };
  return { view, props, grown };
}

describe("a key that scrolls the stage makes its holder a reader, whatever has the focus", () => {
  it.each(cases)("$name", ({ from, key, follows }) => {
    const selected = [...layout.boxes.keys()][0]!;
    const { view, props, grown } = mount(selected);
    const box = view.container.querySelector<HTMLElement>("[data-field=stage]")!;
    expect(box.scrollLeft, "the first reveal brings the node in").toBeGreaterThan(0);
    box.scrollLeft = 0;
    if (key !== null) {
      const target = from === "node" ? view.container.querySelector<SVGGElement>(`[data-node="${selected}"]`)! : box;
      fireEvent.keyDown(target, { key });
    }
    view.rerender(<Stage {...props} layout={grown} />);
    if (follows) expect(box.scrollLeft, "the stage follows the node again").toBeGreaterThan(0);
    else expect(box.scrollLeft, "the stage stays where the reader left it").toBe(0);
  });
});
