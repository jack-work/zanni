import { describe, expect, it } from "vitest";
import { ACROSS_MOST, LEAVES_IN_THREE, LEAVES_IN_TWO, branchOf, layPicture, ranksOf, route, stayingPut, type PictureLayout, type PictureLook, type Point } from "../../packages/react/src/tree-picture-layout";

type Rows = { id: string; parent: string | undefined }[];

const heightOf = (id: string): number => 62 + (Number(id.slice(1)) % 3) * 19;
const widthOf = (id: string): number => (Number(id.slice(1)) % 4 === 0 ? 288 : 236);
const look = (layout: PictureLayout): PictureLook => ({ layout, indent: 34, heightOf, widthOf });

function grown(seed: number, roots: number, size: number): Rows {
  let s = seed;
  const next = (n: number) => (s = (s * 48271) % 2147483647) % n;
  const up = Array.from({ length: size }, (_, i) => (i < roots ? undefined : next(Math.min(i, 9))));
  const rows: Rows = [];
  const walk = (i: number) => {
    rows.push({ id: "n" + i, parent: up[i] === undefined ? undefined : "n" + up[i] });
    up.forEach((p, k) => p === i && walk(k));
  };
  for (let i = 0; i < roots; i++) walk(i);
  return rows;
}

const forests = (["auto", "down", "across"] as const).flatMap((layout) =>
  Array.from({ length: 20 }, (_, i): [string, PictureLayout, Rows] => [layout + " " + i, layout, grown((i + 1) * 7919, 1 + (i % 3), 6 + i * 3)]),
);

interface Leg {
  readonly owner: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

const legs = (owner: string, points: readonly Point[]): Leg[] =>
  points.slice(1).map((b, i) => {
    const a = points[i]!;
    return { owner, x1: Math.min(a.x, b.x), x2: Math.max(a.x, b.x), y1: Math.min(a.y, b.y), y2: Math.max(a.y, b.y) };
  });

describe("the canvas of a tree, tidy", () => {
  it.each(forests)("no card covers another and no line tells a wrong parent: %s", (_name, layout, rows) => {
    const laid = layPicture(rows, look(layout));
    expect(laid.nodes.map((n) => n.id)).toEqual(rows.map((r) => r.id));
    for (const [i, a] of laid.nodes.entries()) {
      for (const b of laid.nodes.slice(i + 1)) expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, a.id + " over " + b.id).toBe(false);
      expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= laid.width && a.y + a.height <= laid.height).toBe(true);
    }
    const lines = [...laid.parent].flatMap(([id, up]) => legs(up, route(laid.byId.get(up)!, laid.byId.get(id)!, laid.falls.get(up), laid.turns.get(id))));
    for (const l of lines) {
      for (const c of laid.nodes) expect(l.x2 > c.x && l.x1 < c.x + c.width && l.y2 > c.y && l.y1 < c.y + c.height, l.owner + " over " + c.id).toBe(false);
      for (const m of lines) if (l.owner !== m.owner) expect(l.x1 <= m.x2 && m.x1 <= l.x2 && l.y1 <= m.y2 && m.y1 <= l.y2, l.owner + " and " + m.owner).toBe(false);
    }
  });
});

const level = (kids: number): Rows => [{ id: "n0", parent: undefined }, ...Array.from({ length: kids }, (_, i) => ({ id: "n" + (i + 1), parent: "n0" }))];

describe("which way a level is drawn", () => {
  const cases: [string, PictureLayout, PictureLayout | undefined, number, boolean][] = [
    ["few side by side", "auto", undefined, ACROSS_MOST, false],
    ["many downwards", "auto", undefined, ACROSS_MOST + 1, true],
    ["few downwards when asked", "down", undefined, 2, true],
    ["many side by side when asked", "across", undefined, 12, false],
    ["the card's own way first", "auto", "down", 2, true],
  ];
  it.each(cases)("%s", (_name, layout, own, kids, falls) => {
    const laid = layPicture(level(kids), { ...look(layout), layoutOf: (id) => (id === "n0" ? own : undefined) });
    expect(laid.falls.has("n0")).toBe(falls);
    const tops = new Set(laid.nodes.slice(1).map((n) => n.y));
    expect(tops.size > 1).toBe(falls);
  });
});

describe("many children that are all leaves", () => {
  const cases: [string, PictureLayout, number, number][] = [
    ["stand in two columns", "auto", ACROSS_MOST + 1, 2],
    ["stand in three when they are very many", "auto", LEAVES_IN_THREE, 3],
    ["stay in one column where the page asks for down, as on a phone", "down", 40, 1],
  ];
  it.each(cases)("%s", (_name, layout, kids, columns) => {
    const laid = layPicture(level(kids), look(layout));
    expect(new Set(laid.nodes.slice(1).map((n) => n.x)).size).toBe(columns);
  });

  it("an open one among them has a row of its own, the rest keep their order around it", () => {
    const rows: Rows = [...level(12)];
    rows.splice(6, 0, { id: "n40", parent: "n5" });
    const laid = layPicture(rows, look("auto"));
    const at = (id: string) => laid.byId.get(id)!;
    const open = at("n5");
    const below = Math.max(open.y + open.height, at("n40").y + at("n40").height);
    expect(open.x).toBe(at("n1").x);
    for (const id of ["n1", "n2", "n3", "n4"]) expect(at(id).y + at(id).height).toBeLessThan(open.y);
    for (const id of ["n6", "n7", "n8"]) expect(at(id).y).toBeGreaterThan(below);
  });

  it("are less than half as high as one column", () => {
    const high = (layout: PictureLayout) => layPicture(level(30), look(layout)).height;
    expect(high("auto") * 2).toBeLessThan(high("down"));
    expect(LEAVES_IN_TWO).toBeLessThanOrEqual(ACROSS_MOST + 1);
  });
});

describe("a card moved by hand", () => {
  const rows: Rows = [...level(3), { id: "n4", parent: "n2" }, { id: "n5", parent: "n4" }];
  const from = (laid: ReturnType<typeof layPicture>, id: string, to: string) => {
    const a = laid.byId.get(id)!;
    const b = laid.byId.get(to)!;
    return [a.x - b.x, a.y - b.y];
  };
  const spots: Point[] = [{ x: 700, y: 40 }, { x: -900, y: -400 }, { x: 10, y: 5 }];
  it.each(spots)("lies at $x, $y from its parent and takes its branch along", (at) => {
    const tidy = layPicture(rows, look("auto"));
    const laid = layPicture(rows, look("auto"), { n2: at });
    expect(from(laid, "n2", "n0")).toEqual([at.x, at.y]);
    for (const id of branchOf(laid, "n2")) expect(from(laid, id, "n2")).toEqual(from(tidy, id, "n2"));
    for (const id of ["n1", "n3"]) expect(from(laid, id, "n0")).toEqual(from(tidy, id, "n0"));
    for (const n of laid.nodes) expect(n.x >= 0 && n.y >= 0 && n.x + n.width <= laid.width && n.y + n.height <= laid.height).toBe(true);
    for (const points of [route(laid.byId.get("n0")!, laid.byId.get("n2")!, undefined)]) {
      for (const [i, p] of points.slice(1).entries()) expect(p.x === points[i]!.x || p.y === points[i]!.y).toBe(true);
    }
  });
  it("the only root stays where it is", () => {
    expect(layPicture(rows, look("auto"), { n0: { x: 400, y: 400 } }).nodes).toEqual(layPicture(rows, look("auto")).nodes);
  });
});

it("a sub-issue he placed stays where it is when its parent comes out of the list after it", () => {
  const size = { widthOf: () => 100, heightOf: () => 40, layout: "down" as const, indent: 20 };
  const list = { id: "list", parent: undefined };
  const spoke = { x: 300, y: 10 };
  const before = layPicture([list, { id: "spoke", parent: "list" }], size, { spoke });
  const rows = [list, { id: "wheel", parent: "list" }, { id: "spoke", parent: "wheel" }];
  const out = { wheel: { x: 0, y: 60 }, spoke };
  const stay = stayingPut(before, layPicture(rows, size, out), "list", ["spoke"]);
  expect(stay).toEqual({ spoke: { x: 300, y: -50 } });
  expect(layPicture(rows, size, { ...out, ...stay }).byId.get("spoke")).toEqual(before.byId.get("spoke"));
});

it.each([
  ["none", [], {}],
  ["one, with its branch", ["wheel"], { wheel: 1, spoke: 1 }],
  ["the newest uppermost", ["sack", "wheel"], { sack: 1, wheel: 2, spoke: 2 }],
  ["a child placed before its parent goes up with it", ["spoke", "sack", "wheel"], { spoke: 3, sack: 2, wheel: 3 }],
  ["a child placed after its parent", ["wheel", "sack", "spoke"], { wheel: 1, sack: 2, spoke: 3 }],
])("placed cards lie on top: %s", (_name, placed, ranks) => {
  const rows = [["list"], ["wheel", "list"], ["spoke", "wheel"], ["sack", "list"]].map(([id, parent]) => ({ id: id as string, parent }));
  const size = { widthOf: () => 100, heightOf: () => 40, layout: "down" as const, indent: 20 };
  expect(Object.fromEntries(ranksOf(layPicture(rows, size), placed))).toEqual(ranks);
});
