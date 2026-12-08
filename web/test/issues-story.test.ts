import type { Json } from "figaro-forms";
import { describe, expect, it } from "vitest";
import { IssueStory, STORY_ROOTS, formOf, type StoryDoor } from "./support/issue-story";
import { forestOf, lookOf, rootRowsOf, countsOf, type FormLook, type IssueNode } from "../src/order/issue-tree";

function fakeDoor() {
  const forms = new Map<string, Record<string, Json>>();
  const writes: string[] = [];
  const door: StoryDoor = { setForm: (id, root) => (forms.set(id, root), writes.push(id)) };
  const look = (form: string): FormLook => {
    const root = forms.get(form);
    return root ? lookOf({ ready: true, phase: "loading", refusal: undefined, error: undefined, root }) : { look: "gone", root: {} };
  };
  const forest = () => forestOf({ rows: rootRowsOf(forms.get(STORY_ROOTS)!), extra: [], look });
  return { door, forms, writes, look, forest };
}

const walk = (nodes: readonly IssueNode[]): IssueNode[] => nodes.flatMap((n) => [n, ...walk(n.children)]);

describe("the invented issue story the order tests replay", () => {
  it("begins with two trees and grows one step at a time to everything done", () => {
    const { door, forest } = fakeDoor();
    const run = new IssueStory(door);
    const sizes = [walk(forest().roots).length];
    while (run.next()) sizes.push(walk(forest().roots).length);
    expect(sizes[0]).toBe(5);
    expect(sizes.every((n, i) => i === 0 || n >= sizes[i - 1]!)).toBe(true);
    expect(sizes.at(-1)).toBeGreaterThan(sizes[0]!);
    const end = forest();
    const finished = walk(end.roots).filter((n) => n.problem === undefined && n.status !== "resolved");
    expect(finished.every((n) => n.status === "done")).toBe(true);
    expect(run.index).toBe(run.total);
  });

  it("is sound at every step: no cycle, no repeat, no malformed form; one deliberate missing form", () => {
    const { door, forest } = fakeDoor();
    const run = new IssueStory(door);
    const seen: string[][] = [];
    do seen.push(forest().problems.map((p) => p.problem ?? "")); while (run.next());
    expect(seen.flat().filter((p) => p !== "gone")).toEqual([]);
    expect(seen[0]).toEqual([]);
    expect(seen.at(-1)).toEqual(["gone"]);
  });

  it("splits into pending nodes that become real nodes when their forms are minted", () => {
    const { door, forest } = fakeDoor();
    const run = new IssueStory(door);
    run.next();
    const pending = forest().byKey.get(formOf(100))!.children;
    expect(pending.map((c) => c.kind)).toEqual(["pending", "pending", "pending"]);
    const id = pending[0]!.key;
    run.next();
    const minted = forest().byKey.get(id)!;
    expect(minted).toMatchObject({ kind: "issue", key: formOf(101), parent: formOf(100) });
    expect(countsOf(forest()).pending).toBe(2);
  });

  it("writes only the forms a step changed", () => {
    const { door, writes } = fakeDoor();
    const run = new IssueStory(door);
    writes.length = 0;
    run.next();
    expect(new Set(writes)).toEqual(new Set([STORY_ROOTS, formOf(100)]));
  });



  it("holds no real handles, ids or titles: every name is in the invented orchard", () => {
    const { door, forms } = fakeDoor();
    const run = new IssueStory(door);
    while (run.next());
    const text = JSON.stringify([...forms]);
    expect(text).not.toMatch(/figaro|zanni|ebac|praxis-gh|gluck|jack|keel/i);
    expect([...forms.keys()].every((id) => /^@7e1a[0-9a-f]{28}$/.test(id))).toBe(true);
  });
});
