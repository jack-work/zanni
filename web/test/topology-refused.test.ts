import { describe, expect, it } from "vitest";
import type { TreeNode, TreeState } from "figaro-forms/aria";
import { REFUSED, topologyNodes } from "../../packages/react/src/jotai/lib/topology";

const node = (id: string, daemon: string): TreeNode => ({ id, daemon, label: id, handle: id, mantra: "", roles: [], children: [], parent: undefined } as unknown as TreeNode);

function twoNodes(): TreeState {
  const a = node("aria-a", "alpha");
  return {
    ready: true,
    freshness: "live",
    error: "figaro.follow: aria c0debd4f-0000-4000-8000-000000000000/@arias not found",
    daemons: [
      { id: "alpha", self: true, form: "f", phase: "live", error: undefined, more: 0 },
      { id: "beta", self: false, form: "f", phase: "live", error: "figaro.follow: aria c0debd4f-0000-4000-8000-000000000000/@arias not found", more: 0 },
    ],
    roots: ["aria-a"],
    more: 0,
    nodes: new Map([["aria-a", a]]),
    reaped: new Map(),
  } as unknown as TreeState;
}

describe("a troupe node that refuses the caller", () => {
  it("shows as unavailable while the other node's tree is untouched", () => {
    const rows = topologyNodes(twoNodes(), undefined, { troupe: {}, arias: {} });
    expect(rows.map((r) => r.id)).toEqual(["@node:alpha", "@node:beta"]);
    expect(rows[0]!.children![0]!.children!.map((c) => c.id)).toEqual(["aria-a"]);
    expect(rows[1]!.mantra).toBe(REFUSED);
    expect(rows[1]!.children).toEqual([]);
    expect(JSON.stringify(rows)).not.toMatch(/figaro\.follow|@arias not found|c0debd4f/);
  });
});

describe("a role in the tree feed", () => {
  it("is no row, as in the pager's l: its figaros rise to the nearest figaro above, by recency, and a vacant role vanishes", () => {
    const top = { ...node("aria-top", "alpha"), children: ["@frontend"], activeAt: 1 } as unknown as TreeNode;
    const role = { ...node("@frontend", "alpha"), kind: "role", roleName: "frontend", target: "aria-held", children: ["aria-held", "@nested"], parent: "aria-top" } as unknown as TreeNode;
    const nested = { ...node("@nested", "alpha"), kind: "role", roleName: "nested", children: ["aria-deep"], parent: "@frontend" } as unknown as TreeNode;
    const held = { ...node("aria-held", "alpha"), roles: ["@frontend"], parent: "@frontend", activeAt: 5 } as unknown as TreeNode;
    const deep = { ...node("aria-deep", "alpha"), parent: "@nested", activeAt: 9 } as unknown as TreeNode;
    const vacant = { ...node("@qa", "alpha"), kind: "role", roleName: "qa", target: undefined } as unknown as TreeNode;
    const state = { ...twoNodes(), roots: ["@qa", "aria-top"], nodes: new Map([["aria-top", top], ["@frontend", role], ["@nested", nested], ["aria-held", held], ["aria-deep", deep], ["@qa", vacant]]) } as unknown as TreeState;
    const arias = topologyNodes(state, undefined, { troupe: {}, arias: {} })[0]!.children![0]!;
    expect(arias.count).toBe(1);
    const rows = arias.children!;
    expect(rows.map((r) => [r.label, r.count])).toEqual([["aria-top", 2]]);
    expect(rows[0]!.children!.map((r) => [r.label, r.role, r.count])).toEqual([
      ["aria-deep", "", null],
      ["aria-held", "@frontend", null],
    ]);
  });
});
