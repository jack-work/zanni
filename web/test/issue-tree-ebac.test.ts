import type { JsonObject } from "figaro-forms";
import { describe, expect, it } from "vitest";
import { countsOf, forestOf, lookOf, rootRowsOf, topOf, type FormLook, type IssueNode } from "../src/order/issue-tree";

// The fixture is written by ebac's own sync code (ghcache creator.mint and rootsWrites, children[] as cmdSplit writes them):
// ISSUE_TREES_FIXTURE=<path> go test ./internal/ghcache -run TestTheIssueTreesFixture, in ebac's plugins/github.
import orchard from "./fixtures/issue-trees/orchard.json";

const fixture = orchard as unknown as { synthetic: boolean; roots: string; forms: Record<string, JsonObject> };
const form = (n: number): string => "@c0ffee" + String(n).padStart(26, "0");
const look = (id: string): FormLook => {
  const root = fixture.forms[id];
  return root ? lookOf({ ready: true, phase: "ready", refusal: undefined, error: undefined, root }) : { look: "gone", root: {} };
};
const shape = (n: IssueNode): unknown => [n.number ?? n.kind, n.status, n.children.map(shape)];

describe("the issue forest over forms ebac's sync wrote", () => {
  const rows = rootRowsOf(fixture.forms[fixture.roots]!);
  const forest = forestOf({ rows, extra: [], look });

  it("is invented", () => expect(fixture.synthetic).toBe(true));

  it("reads the roots rows newest first", () => {
    expect(rows.map((r) => r.form)).toEqual([form(7010), form(7007), form(7001), form(7011)]);
    expect(rows[0]).toMatchObject({ topic: "Hives", status: "claimed", updatedAt: "2026-12-05T12:00:00Z" });
  });

  it("walks children[].form, keeps pending pieces, and hangs the nested issue 0 under its piece", () => {
    expect(forest.roots.map(shape)).toEqual([
      [7010, "claimed", []],
      [7001, "split", [[7002, "done", []], [7003, "split", [[7005, "in-progress", []], ["pending", "claimed", []], [7007, "claimed", []]]], [7004, "claimed", []]]],
      [7011, "resolved", []],
    ]);
    expect(forest.problems).toEqual([]);
  });

  it("draws a piece whose form never reached the parent from its entry, number and all", () => {
    const fence = forest.roots[1]!.children[2]!;
    expect(fence).toMatchObject({ kind: "pending", form: undefined, number: 7004, k: 3, summary: "Fence the field" });
  });

  it("reads the mint's nested praxis keys, its leaf keys and parent_form", () => {
    const dig = forest.byKey.get(form(7002))!;
    expect(dig).toMatchObject({ topic: "Orchard", k: 1, n: 3, number: 7002, parentForm: form(7001), delivers: "Dig the rows, delivered" });
    expect(dig.leaf.map(([k]) => k)).toEqual(["live_change", "files", "verify", "mutation"]);
    expect(forest.byKey.get(form(7011))).toMatchObject({ status: "resolved", reason: "wont-do" });
  });

  it("climbs a deep link to its top by parent_form", () => {
    expect(topOf(form(7007), look)).toBe(form(7001));
    expect(topOf(form(7004), look)).toBe(form(7001));
  });

  it("counts every node once", () => {
    expect(countsOf(forest)).toMatchObject({ total: 9, pending: 2 });
  });
});
