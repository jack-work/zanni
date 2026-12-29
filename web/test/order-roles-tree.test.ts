import type { TreeNode, TreeState } from "figaro-forms/aria";
import { describe, expect, it } from "vitest";
import type { FormRead } from "../src/order/drawn";
import { rolesTree } from "../src/order/roles-tree";

const node = (o: Partial<TreeNode> & { id: string }): TreeNode => ({ kind: "aria", label: o.id, roleName: undefined, target: undefined, handle: undefined, mantra: undefined, parent: undefined, children: [], daemon: "d", state: "idle", status: "live", roles: [], cwd: undefined, activeAt: undefined, ctx: undefined, ctxLimit: undefined, reapsAt: undefined, bound: false, ...o });
const seat = (id: string, name: string, target?: string) => node({ id, kind: "role", roleName: name, target, state: "form" });
const tree = (...nodes: TreeNode[]): TreeState => ({ ready: true, freshness: "current", error: undefined, daemons: [], roots: [], more: 0, nodes: new Map(nodes.map((n) => [n.id, n])), reaped: new Map() });
const MILLER = "@c0ffee0d";
const LEAD = "@7e1a0000000000000000000000000002";
const NOW = 1_000_000_000;

const read = (chartered: Record<string, object>) => (id: string): FormRead => ({ look: "ready", root: chartered[id] ? { chartered: chartered[id] } : {} });
const seats = read({ [MILLER]: { root: MILLER, seat: "king" }, [LEAD]: { root: MILLER, "reports-to": "@c0ffee0d", seat: "lead" } });

describe("the chartered seats as a tree", () => {
  it("hangs the figaros at work under their holder, past one that sleeps, and no seat's holder twice", () => {
    const t = rolesTree(
      tree(
        seat(MILLER, "Miller", "m"),
        seat(LEAD, "Mill Lead", "l"),
        node({ id: "m", handle: "tall-oak", state: "active", children: ["l", "s"] }),
        node({ id: "l", handle: "red-fox", children: ["d"], ctx: 250, ctxLimit: 1000, activeAt: NOW - 120_000 }),
        node({ id: "d", state: "dormant", children: ["w"] }),
        node({ id: "w", handle: "old-owl", mantra: "Mend the wheel", state: "active", children: ["w2"] }),
        node({ id: "w2", mantra: "Grease it" }),
        node({ id: "s", state: "dormant" }),
      ),
      seats,
    );
    expect(Object.fromEntries(t.nodes.map((n) => [n.title, [n.parent, n.state.word, n.who]]))).toEqual({
      Miller: [undefined, "active", "tall-oak"],
      "Mill Lead": [MILLER, "idle", "red-fox"],
      "Mend the wheel": [LEAD, "active", "old-owl"],
      "Grease it": ["w", "idle", undefined],
    });
    expect(t.details.get(LEAD)!(NOW).facts).toEqual([
      { name: "figaro", value: "red-fox" },
      { name: "context", value: "25 %" },
      { name: "last at work", value: "2 min ago" },
    ]);
  });

  it("names an empty seat, and one whose holder is not in the listing", () => {
    const t = rolesTree(tree(seat(MILLER, "Miller"), seat(LEAD, "Mill Lead", "gone0000")), seats, new Set(["c0ffee0d"]));
    expect(t.nodes.map((n) => [n.title, n.state.word])).toEqual([["Mill Lead", "held"], ["Miller", "vacant"]]);
  });

  it("asks for no form but those of held seats, and hangs one that does not answer under the top", () => {
    const asked: string[] = [];
    const slow = (id: string): FormRead => (asked.push(id), id === LEAD ? { look: "loading" } : seats(id));
    const others = Array.from({ length: 900 }, (_, i) => seat("@beef" + String(i).padStart(4, "0"), "form " + i));
    const t = rolesTree(tree(seat(MILLER, "Miller", "m"), seat(LEAD, "Mill Lead", "l"), ...others, node({ id: "m" }), node({ id: "l" })), slow);
    expect(asked.sort()).toEqual([MILLER, LEAD].sort());
    expect(t.nodes.map((n) => [n.title, n.parent])).toEqual([["Mill Lead", MILLER], ["Miller", undefined]]);
  });

  it("draws a seat that is not read yet when another names it as its own, and no other", () => {
    const slow = (id: string): FormRead => (id === MILLER ? { look: "loading" } : seats(id));
    const other = seat("@7e1a0000000000000000000000000003", "Some form", "x");
    const t = rolesTree(tree(seat(MILLER, "Miller", "m"), seat(LEAD, "Mill Lead", "l"), other, node({ id: "m" }), node({ id: "l" }), node({ id: "x" })), (id) => (id === other.id ? { look: "loading" } : slow(id)), new Set(), "left out");
    expect(t.nodes.map((n) => [n.title, n.parent])).toEqual([["Mill Lead", MILLER], ["Miller", undefined]]);
  });

  it("stops where figaros name each other as children", () => {
    const t = rolesTree(tree(seat(MILLER, "Miller", "m"), node({ id: "m", children: ["a"] }), node({ id: "a", children: ["b"] }), node({ id: "b", children: ["a"] })), seats);
    expect(t.nodes).toHaveLength(3);
  });
});
