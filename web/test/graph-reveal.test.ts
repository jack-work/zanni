import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { readerKey, revealNode } from "../src/order/graph-view";

const rect = (left: number, top: number, width: number, height: number): DOMRect => ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

function stage(view: DOMRect): HTMLElement {
  const box = document.createElement("div");
  Object.defineProperties(box, { clientWidth: { value: view.width }, clientHeight: { value: view.height }, clientLeft: { value: 0 }, clientTop: { value: 0 } });
  box.getBoundingClientRect = () => view;
  return box;
}

function node(at: DOMRect): Element {
  const el = document.createElement("div");
  el.getBoundingClientRect = () => at;
  return el;
}

beforeEach(() => vi.spyOn(window, "scrollBy").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe("revealing a graph node in its stage", () => {
  it("scrolls right by the part of the node past the right edge", () => {
    const box = stage(rect(20, 200, 900, 600));
    revealNode(box, node(rect(1170, 300, 190, 50)), true);
    expect(box.scrollLeft).toBe(1360 - 920);
    expect(box.scrollTop).toBe(0);
  });

  it("scrolls back by the part of the node before the left and top edges", () => {
    const box = stage(rect(20, 200, 900, 600));
    box.scrollLeft = 500;
    box.scrollTop = 80;
    revealNode(box, node(rect(0, 150, 100, 40)), true);
    expect(box.scrollLeft).toBe(480);
    expect(box.scrollTop).toBe(30);
  });

  it("rounds a fractional gap outwards, as a scroll position holds whole pixels", () => {
    const box = stage(rect(20, 200, 900, 600));
    revealNode(box, node(rect(700.4, 300, 220.9, 50)), true);
    expect(box.scrollLeft).toBe(2);
  });

  it("leaves a node that is inside the stage where it is", () => {
    const box = stage(rect(20, 200, 900, 600));
    revealNode(box, node(rect(400, 300, 190, 50)), true);
    expect(box.scrollLeft).toBe(0);
    expect(box.scrollTop).toBe(0);
  });

  it("leaves the page alone when only the stage is to follow the node", () => {
    const by = vi.mocked(window.scrollBy);
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    revealNode(stage(rect(20, 200, 900, 600)), node(rect(400, 780, 190, 50)), false);
    expect(by).not.toHaveBeenCalled();
  });

  it("brings a node that lies below the window into view", () => {
    const by = vi.mocked(window.scrollBy);
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    revealNode(stage(rect(20, 200, 900, 600)), node(rect(400, 780, 190, 50)), true);
    expect(by).toHaveBeenCalledWith(0, 30);
  });
});

describe("which keys make a keyboard reader of the stage", () => {
  const { cases } = JSON.parse(readFileSync("test/fixtures/graph-reader-keys.json", "utf8")) as { cases: { key: string; onStage: boolean; reader: boolean }[] };
  it.each(cases)("$key with the stage focused: $onStage reads as the reader: $reader", ({ key, onStage, reader }) => {
    expect(readerKey(key, onStage)).toBe(reader);
  });
});
