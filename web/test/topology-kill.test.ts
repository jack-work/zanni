import { describe, expect, it } from "vitest";
import type { TreeNode, TreeState } from "figaro-forms/aria";
import { killLine } from "../../packages/react/src/jotai/lib/topology";

const node = (id: string, children: string[] = [], kind = "figaro"): TreeNode => ({ id, kind, daemon: "alpha", label: id, handle: id, mantra: "", roles: [], children, parent: undefined } as unknown as TreeNode);

const state = (nodes: TreeNode[]): TreeState => ({ nodes: new Map(nodes.map((n) => [n.id, n])) } as unknown as TreeState);

describe("the kill line says what a kill takes, since the daemon's kill reaps the forks too", () => {
  it("names a lone aria alone", () => {
    expect(killLine(state([node("c0de-a")]), "c0de-a")).toBe("c0de-a");
  });

  it("counts every fork below, at any depth, and not the roles", () => {
    const tree = state([node("c0de-a", ["c0de-b", "c0de-c", "@lane"]), node("c0de-b", ["c0de-d"]), node("c0de-c"), node("c0de-d"), node("@lane", [], "role")]);
    expect(killLine(tree, "c0de-a")).toBe("c0de-a and its 3 forks");
    expect(killLine(tree, "c0de-b")).toBe("c0de-b and its fork");
  });

  it("survives a cycle in a damaged feed", () => {
    const tree = state([node("c0de-a", ["c0de-b"]), node("c0de-b", ["c0de-a"])]);
    expect(killLine(tree, "c0de-a")).toBe("c0de-a and its fork");
  });
});
