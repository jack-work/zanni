import type { Json } from "figaro-forms";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_ROOTS, DemoRunner, formOf, type DemoDoor } from "../src/order/issues-demo";
import { forestOf, lookOf, rootRowsOf, countsOf, type FormLook, type IssueNode } from "../src/order/issue-tree";

function fakeDoor() {
  const forms = new Map<string, Record<string, Json>>();
  const writes: string[] = [];
  const door: DemoDoor = {
    setForm: (id, root) => (forms.set(id, root), writes.push(id)),
    dropForm: (id) => (forms.delete(id), writes.push("drop " + id)),
  };
  const look = (form: string): FormLook => {
    const root = forms.get(form);
    return root ? lookOf({ ready: true, phase: "loading", refusal: undefined, error: undefined, root }) : { look: "gone", root: {} };
  };
  const forest = () => forestOf({ rows: rootRowsOf(forms.get(DEMO_ROOTS)!), extra: [], look });
  return { door, forms, writes, look, forest };
}

const walk = (nodes: readonly IssueNode[]): IssueNode[] => nodes.flatMap((n) => [n, ...walk(n.children)]);

afterEach(() => vi.useRealTimers());

describe("the demo story", () => {
  it("begins with two trees and grows one step at a time to everything done", () => {
    const { door, forest } = fakeDoor();
    const run = new DemoRunner(door);
    const sizes = [walk(forest().roots).length];
    while (run.next()) sizes.push(walk(forest().roots).length);
    expect(sizes[0]).toBe(5);
    expect(sizes.every((n, i) => i === 0 || n >= sizes[i - 1]!)).toBe(true);
    expect(sizes.at(-1)).toBeGreaterThan(sizes[0]!);
    const end = forest();
    const finished = walk(end.roots).filter((n) => n.problem === undefined && n.status !== "resolved");
    expect(finished.every((n) => n.status === "done")).toBe(true);
    expect(run.snapshot()).toMatchObject({ index: run.total, total: run.total });
  });

  it("is sound at every step: no cycle, no repeat, no malformed form; one deliberate missing form", () => {
    const { door, forest } = fakeDoor();
    const run = new DemoRunner(door);
    const seen: string[][] = [];
    do seen.push(forest().problems.map((p) => p.problem ?? "")); while (run.next());
    expect(seen.flat().filter((p) => p !== "gone")).toEqual([]);
    expect(seen[0]).toEqual([]);
    expect(seen.at(-1)).toEqual(["gone"]);
  });

  it("splits into pending nodes that become real nodes when their forms are minted", () => {
    const { door, forest } = fakeDoor();
    const run = new DemoRunner(door);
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
    const run = new DemoRunner(door);
    writes.length = 0;
    run.next();
    expect(new Set(writes)).toEqual(new Set([DEMO_ROOTS, formOf(100)]));
  });

  it("plays on a timer, pauses, and restarts from the first tree", () => {
    vi.useFakeTimers();
    const { door, forest, forms } = fakeDoor();
    const run = new DemoRunner(door, 1000);
    run.play();
    expect(run.snapshot().playing).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(run.snapshot().index).toBe(3);
    run.pause();
    vi.advanceTimersByTime(5000);
    expect(run.snapshot()).toMatchObject({ index: 3, playing: false });
    run.restart();
    expect(run.snapshot()).toMatchObject({ index: 0, playing: true });
    expect(walk(forest().roots)).toHaveLength(5);
    expect(forms.has(formOf(101))).toBe(false);
    vi.advanceTimersByTime(1000 * run.total + 10);
    expect(run.snapshot()).toMatchObject({ index: run.total, playing: false });
    run.dispose();
  });

  it("tells a subscriber when the state moves", () => {
    const { door } = fakeDoor();
    const run = new DemoRunner(door);
    const heard = vi.fn();
    const off = run.subscribe(heard);
    run.next();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(run.snapshot().note).toBe("100 splits into three pieces, none created yet");
    off();
    run.next();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("holds no real handles, ids or titles: every name is in the invented orchard", () => {
    const { door, forms } = fakeDoor();
    const run = new DemoRunner(door);
    while (run.next());
    const text = JSON.stringify([...forms]);
    expect(text).not.toMatch(/figaro|zanni|ebac|augustine|praxis-gh|gluck|jack|keel/i);
    expect([...forms.keys()].every((id) => id === DEMO_ROOTS || /^@7e1a\d{28}$/.test(id))).toBe(true);
  });
});
