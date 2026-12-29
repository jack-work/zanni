import type { TreeNodeData } from "zanni-react";
import { describe, expect, it } from "vitest";
import { layPicture, type Places } from "../../packages/react/src/tree-picture-layout";
import { dressOf, focusOn, planOf, type Hung } from "../src/comedia/focus";

const node = (id: string, ...children: TreeNodeData[]): TreeNodeData => ({ id, label: id, children });
const mill = node("king", node("mill", node("roof", node("tile"), node("beam"), node("gutter")), node("race")), node("inn"));

function lay(width: number, places: Places = {}, hung?: Hung, all = [mill]) {
  const focus = focusOn(all, "roof", hung)!;
  const dress = dressOf(focus, width);
  const rows: { id: string; parent: string | undefined }[] = [];
  const walk = (nodes: readonly TreeNodeData[], parent?: string) => nodes.forEach((n) => (rows.push({ id: n.id, parent }), walk(n.children ?? [], n.id)));
  walk(focus.roots);
  return layPicture(rows, { layout: "auto", indent: 20, widthOf: (id) => dress(id)?.width ?? 0, heightOf: () => 50 }, places, planOf(focus, width));
}

describe("drawing aside in the focus view", () => {
  it.each([1280, 393])("moves the one card and reties its own line only, %i wide", (width) => {
    const was = lay(width);
    const now = lay(width, { beam: { x: 300, y: 400 } });
    for (const n of was.nodes) if (n.id !== "beam") expect(now.byId.get(n.id)).toEqual(n);
    const roof = now.at.get("roof")!;
    expect(now.at.get("beam")).toEqual({ x: roof.x + 300, y: roof.y + 400 });
    expect(now.knots!.get("children")!.strays).toEqual([false, true, false]);
    expect(now.knots!.get("children")!.legs[0]).toEqual(was.knots!.get("children")!.legs[0]);
  });

  it("ties a line drawn out of a list to its queue", () => {
    const item = { id: "roof", title: "roof", state: { word: "", tone: "idle" }, face: { kind: "queue" } };
    const queue = { ...node("roof", node("tile"), node("beam")), item } as unknown as TreeNodeData;
    const focus = focusOn([queue], "roof")!;
    const rows = [{ id: "roof", parent: undefined }, { id: "beam", parent: "roof" }];
    const laid = layPicture(rows, { layout: "auto", indent: 20, widthOf: (id) => dressOf(focus, 1280)(id)!.width, heightOf: () => 50 }, { beam: { x: 40, y: 200 } }, planOf(focus, 1280));
    expect(laid.at.get("beam")).toEqual({ x: 40, y: 200 });
    expect(laid.knots!.get("loose beam")!.strays).toEqual([true]);
  });
});

describe("hanging in the focus view", () => {
  const hungUnder = (under: string): TreeNodeData => {
    const tile = node("tile");
    const kid = (id: string) => node(id, ...(id === under ? [tile] : []));
    return node("king", node("mill", node("roof", kid("beam"), kid("gutter")), kid("race")), kid("inn"));
  };

  it.each([[1280, "beam"], [1280, "race"], [393, "beam"], [393, "inn"]] as const)("keeps the card in sight until it is saved, %i wide, under %s", (width, under) => {
    const laid = lay(width, {}, { id: "tile", under }, [hungUnder(under)]);
    expect(laid.parent.get("tile")).toBe(under);
    expect(laid.knots!.get("hung")!.legs).toHaveLength(1);
    const boxes = laid.nodes;
    for (const a of boxes) for (const b of boxes) if (a.id < b.id) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
  });
});
