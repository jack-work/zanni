import { describe, expect, it } from "vitest";
import { columnsFor, gatherLists, type Held } from "../../packages/react/src/tree-picture-list";
import { nestItems, type TreeItem } from "../../packages/react/src/tree-source";
import { treeRows } from "../../packages/react/src/tree-rows";

const seat: TreeItem = { id: "@mill", title: "Mill", state: { word: "idle", tone: "idle" }, face: { kind: "seat" } };
const queue: TreeItem = { id: "queue", parent: "@mill", title: "Queue", state: { word: "3 open", tone: "idle" }, face: { kind: "queue", open: 3 } };
const issue = (id: string, parent = "queue", more: Partial<TreeItem> = {}): TreeItem => ({ id, parent, title: "Issue " + id, state: { word: "new", tone: "idle" }, face: { kind: "issue" }, ...more });
const items = [
  seat,
  queue,
  issue("wheel", "queue", { who: "Miller" }),
  issue("spoke", "wheel"),
  issue("sack", "queue", { tags: [{ word: "broken", tone: "bad" }] }),
  issue("rope", "queue", { face: { kind: "question" }, state: { word: "asks Miller", tone: "waiting" } }),
];
const at = { x: 400, y: 20 };

interface Row {
  readonly name: string;
  readonly shut?: readonly string[];
  readonly out?: Record<string, typeof at>;
  readonly held?: Held;
  readonly cards: Record<string, string | undefined>;
  readonly lines: readonly string[];
}

const rows: Row[] = [
  { name: "an open queue is one card, with its issues and theirs as lines", cards: { "@mill": undefined, queue: "@mill" }, lines: ["0 wheel", "1 spoke", "0 sack", "0 rope"] },
  { name: "a folded queue has no lines", shut: ["queue"], cards: { "@mill": undefined, queue: "@mill" }, lines: [] },
  { name: "a folded line hides the lines under it", shut: ["wheel"], cards: { "@mill": undefined, queue: "@mill" }, lines: ["0 wheel", "0 sack", "0 rope"] },
  { name: "a line with a place is a card of its own, and takes its children along", out: { wheel: at }, cards: { "@mill": undefined, queue: "@mill", wheel: "queue", spoke: "wheel" }, lines: ["0 sack", "0 rope"] },
  { name: "a line under a line hangs on the queue's card when it is out", out: { spoke: at }, cards: { "@mill": undefined, queue: "@mill", spoke: "queue" }, lines: ["0 wheel", "0 sack", "0 rope"] },
  { name: "a line in the hand is a card and keeps its place in the list", held: { id: "sack", at }, cards: { "@mill": undefined, queue: "@mill", sack: "queue" }, lines: ["0 wheel", "1 spoke", "0 sack held", "0 rope"] },
];

const gathered = (row: Row) => gatherLists(treeRows(nestItems(items), (id) => !row.shut?.includes(id)), { ...row.out, ...(row.held && { [row.held.id]: row.held.at }) }, row.held);

describe("a queue as a list", () => {
  it.each(rows)("$name", (row) => {
    const cards = gathered(row);
    expect(Object.fromEntries(cards.map((c) => [c.id, c.parent]))).toEqual(row.cards);
    expect(cards.flatMap((c) => c.lines).map((l) => l.depth + " " + l.id + (l.held ? " held" : ""))).toEqual(row.lines);
  });

  it("says who holds a line, what is broken and who is asked", () => {
    const lines = gathered({ name: "", cards: {}, lines: [] }).flatMap((c) => c.lines);
    expect(lines.map((l) => [l.id, l.note, l.mark])).toEqual([["wheel", "Miller", ""], ["spoke", "", ""], ["sack", "", "broken"], ["rope", "asks Miller", ""]]);
  });

  it.each([
    [5, 900, 1],
    [42, 900, 2],
    [119, 900, 4],
    [400, 900, 4],
    [42, 1800, 1],
  ])("%i lines in a window %i high stand in %i columns", (count, room, columns) => {
    expect(columnsFor(count, { column: 360, line: 27, most: 4, zoom: 0.8 }, room)).toBe(columns);
  });
});
