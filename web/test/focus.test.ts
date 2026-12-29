import type { TreeNodeData } from "zanni-react";
import { describe, expect, it } from "vitest";
import { dressOf, focusOn, planOf } from "../src/comedia/focus";
import { parsePlace, placeHash } from "../src/comedia/route";

const node = (id: string, ...children: TreeNodeData[]): TreeNodeData => ({ id, label: id, children });
const mill = node("king", node("mill", node("wheel", node("spoke")), node("race"), node("roof", node("tile"), node("beam", node("nail")), node("gutter"))), node("farm", node("cow")), node("inn"));
const ids = (l: readonly TreeNodeData[]): string[] => l.flatMap((n) => [n.id, ...ids(n.children ?? [])]);

describe("the focus view", () => {
  const roof = focusOn([mill], "roof")!;

  it("shows the ancestors, what stands beside them and the own children, no nieces and no grandchildren", () => {
    expect(roof.spine).toEqual(["king", "mill", "roof"]);
    expect(roof.beside).toEqual([{ under: "king", ids: ["farm", "inn"] }, { under: "mill", ids: ["wheel", "race"] }]);
    expect(roof.children).toEqual(["tile", "beam", "gutter"]);
    expect(ids(roof.roots).sort()).toEqual(["beam", "farm", "gutter", "inn", "king", "mill", "race", "roof", "tile", "wheel"]);
  });

  it("stands on the first one when none or an unknown one is named", () => {
    expect([focusOn([mill], undefined)!.node, focusOn([mill], "gone")!.node]).toEqual(["king", "king"]);
    expect(focusOn([], "x")).toBeUndefined();
  });

  it.each([1280, 393])("puts the chosen one at the left, larger, with nothing over another, %i wide", (width) => {
    const dress = dressOf(roof, width);
    const sizeOf = (id: string) => ({ width: dress(id)!.width, height: { large: 100, middle: 60, small: 32 }[dress(id)!.size] });
    const { at, knots } = planOf(roof, width)(sizeOf);
    const boxes = [...at].map(([id, p]) => ({ id, ...p, ...sizeOf(id) }));
    expect(boxes).toHaveLength(10);
    for (const id of roof.spine) expect(at.get(id)!.x).toBe(0);
    expect(dress("roof")!.size).toBe("large");
    for (const a of boxes) {
      expect(a.x + a.width).toBeLessThanOrEqual(width - 48);
      for (const b of boxes) if (a.id < b.id) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
    }
    for (const id of roof.children) expect(at.get(id)!.y).toBeGreaterThan(at.get("roof")!.y);
    expect(knots.every((k) => k.legs.length === k.downs.length)).toBe(true);
  });

  it("says on a narrow screen whose the groups below are", () => {
    const { knots } = planOf(roof, 393)(() => ({ width: 300, height: 40 }));
    expect(knots.flatMap((k) => k.caption?.text ?? [])).toEqual(["Also under mill", "Also under king"]);
    const queue = { ...node("queue", node("one"), node("two")), item: { title: "Queue", face: { kind: "queue" } } } as unknown as TreeNodeData;
    const one = planOf(focusOn([node("mill", queue)], "one")!, 393)(() => ({ width: 300, height: 40 }));
    expect(one.knots.flatMap((k) => k.caption?.text ?? [])).toEqual(["Also in the queue of mill"]);
    expect(planOf(roof, 1280)(() => ({ width: 300, height: 40 })).knots.some((k) => k.caption)).toBe(false);
  });

  it("stands in the address, with the pane or without it", () => {
    expect(parsePlace(placeHash("all", "@a", "focus"))).toEqual({ store: "local", root: "all", node: "@a", view: "focus", pane: false });
    expect(parsePlace(placeHash("all", "@a", "focus", true))!.pane).toBe(true);
    expect(parsePlace(placeHash("all", "@a"))).toEqual({ store: "local", root: "all", node: "@a" });
  });
});
