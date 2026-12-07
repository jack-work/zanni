import type { JsonObject } from "figaro-forms";
import type { BoundFormState } from "figaro-forms/aria";
import { describe, expect, it } from "vitest";
import { CHILDREN_CAP, FOREST_CAP, blocksOf, countsOf, forestOf, lookOf, openByDefault, rootRowsOf, rowsOf, topOf, trailOf, type FormLook, type RootRow } from "../src/order/issue-tree";

type Forms = Record<string, FormLook | JsonObject>;

const id = (name: string): string => "@c0ffee" + [...name].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").padStart(26, "0");

const ready = (root: JsonObject): FormLook => ({ look: "ready", root });
const issue = (o: JsonObject): JsonObject => ({ praxis: { topic: "tessera", k: 0, n: 2, status: "claimed", summary: "an invented summary", ...o } });
const row = (form: string, topic = "tessera"): RootRow => ({ form, topic, status: "claimed", updatedAt: "" });

const lookIn = (forms: Forms) => (form: string): FormLook => {
  const found = forms[form];
  if (!found) return { look: "gone", root: {} };
  return "look" in found && typeof found.look === "string" ? (found as FormLook) : ready(found as JsonObject);
};

describe("the issue forest", () => {
  it("builds nodes from nested and flat praxis keys and numbers written as text", () => {
    const forms: Forms = {
      [id("a")]: { "praxis.topic": "tessera", "praxis.k": "0", "praxis.n": 1, "praxis.status": "split", "praxis.summary": "root", "praxis.children": [{ number: "#7", k: 1, summary: "first", status: "claimed", form: id("b") }] },
      [id("b")]: issue({ k: 1, n: 1, parent: 4, parent_form: id("a"), summary: "first piece", delivers: "a thing", status: "in-progress", assignee: "ant", prs: [12, "#13"], path: [{ k: 2, n: 5 }], size: "S", files: ["x.go"], contract: "", risks: [] }),
    };
    const forest = forestOf({ rows: [row(id("a"))], extra: [], look: lookIn(forms) });
    const [root] = forest.roots;
    expect(root).toMatchObject({ key: id("a"), kind: "issue", status: "split", k: 0, n: 1, summary: "root", depth: 0 });
    const piece = root!.children[0]!;
    expect(piece).toMatchObject({ key: id("b"), parent: id("a"), parentForm: id("a"), depth: 1, summary: "first piece", delivers: "a thing", status: "in-progress", assignee: "ant", prs: [12, 13], path: [{ k: 2, n: 5 }], number: 7 });
    expect(piece.leaf).toEqual([["files", ["x.go"]], ["size", "S"]]);
    expect(forest.problems).toEqual([]);
  });

  it("draws a pending child from its entry and swaps in the real node once its form is minted", () => {
    const parent = (children: JsonObject[]): JsonObject => issue({ status: "split", children });
    const entry = { id: "c0ffee112233", state: "pending", k: 1, summary: "to be minted", status: "claimed" };
    const before = forestOf({ rows: [row(id("a"))], extra: [], look: lookIn({ [id("a")]: parent([entry]) }) });
    const pending = before.roots[0]!.children[0]!;
    expect(pending).toMatchObject({ key: "pending:c0ffee112233", kind: "pending", form: undefined, summary: "to be minted", k: 1, status: "claimed", problem: undefined });
    expect(before.byKey.get("pending:c0ffee112233")).toBe(pending);

    const after = forestOf({
      rows: [row(id("a"))],
      extra: [],
      look: lookIn({ [id("a")]: parent([{ ...entry, state: "minted", number: 9, form: id("c") }]), [id("c")]: issue({ k: 1, n: 1, number: 9, status: "in-progress", summary: "minted now" }) }),
    });
    const minted = after.roots[0]!.children[0]!;
    expect(minted).toMatchObject({ key: id("c"), kind: "issue", form: id("c"), number: 9, summary: "minted now", status: "in-progress" });
    expect(after.byKey.get("pending:c0ffee112233")).toBe(minted);
  });

  it("falls back on the entry while a minted form is still loading, and says nothing about it", () => {
    const forms: Forms = { [id("a")]: issue({ status: "split", children: [{ number: 3, k: 1, summary: "waiting", status: "claimed", form: id("c") }] }), [id("c")]: { look: "loading", root: {} } };
    const forest = forestOf({ rows: [row(id("a"))], extra: [], look: lookIn(forms) });
    expect(forest.roots[0]!.children[0]).toMatchObject({ key: id("c"), problem: "loading", summary: "waiting", status: "claimed" });
    expect(forest.problems).toEqual([]);
  });

  it("names a form that is missing, refused or unreadable, and keeps the siblings", () => {
    const forms: Forms = {
      [id("a")]: issue({
        status: "split",
        children: [
          { number: 1, form: id("gone") },
          { number: 2, form: id("refused"), summary: "kept from the entry" },
          { number: 3, form: id("broken") },
          { number: 4, form: id("fine") },
        ],
      }),
      [id("refused")]: { look: "refused", root: {} },
      [id("broken")]: { look: "unreadable", root: {} },
      [id("fine")]: issue({ k: 4, summary: "fine" }),
    };
    const forest = forestOf({ rows: [row(id("a"))], extra: [], look: lookIn(forms) });
    expect(forest.roots[0]!.children.map((c) => [c.key, c.problem])).toEqual([[id("gone"), "gone"], [id("refused"), "refused"], [id("broken"), "unreadable"], [id("fine"), undefined]]);
    expect(forest.problems.map((p) => p.key)).toEqual([id("gone"), id("refused"), id("broken")]);
    expect(forest.roots[0]!.children[1]!.summary).toBe("kept from the entry");
  });

  it("names a read that failed for another reason as a failure, not as closed", () => {
    const forms: Forms = { [id("a")]: issue({ status: "split", children: [{ number: 1, form: id("b"), summary: "kept" }] }), [id("b")]: { look: "failed", root: {} } };
    const forest = forestOf({ rows: [row(id("a"))], extra: [], look: lookIn(forms) });
    expect(forest.roots[0]!.children[0]).toMatchObject({ key: id("b"), problem: "failed", summary: "kept" });
    expect(forest.problems.map((p) => p.key)).toEqual([id("b")]);
  });

  it("follows only children[].form values that are form ids, and names the rest", () => {
    const forms: Forms = { [id("a")]: issue({ status: "split", children: [{ number: 1, form: "@short", summary: "bad id" }, { number: 2, form: "c0ffee00000000000000000000000062" }, { number: 3, form: id("b") }] }), [id("b")]: issue({ k: 3 }) };
    const asked: string[] = [];
    const look = lookIn(forms);
    const forest = forestOf({ rows: [row(id("a"))], extra: [], look: (f) => (asked.push(f), look(f)) });
    expect(forest.roots[0]!.children.map((c) => [c.form, c.kind, c.problem, c.summary])).toEqual([
      [undefined, "unlinked", "badform", "bad id"],
      [undefined, "unlinked", "badform", ""],
      [id("b"), "issue", undefined, "an invented summary"],
    ]);
    expect(new Set(asked)).toEqual(new Set([id("a"), id("b")]));
  });

  it("follows at most CHILDREN_CAP children of one issue and counts the ones it dropped", () => {
    const N = 100_000;
    const kid = (i: number): string => "@7e1a" + String(i).padStart(28, "0");
    const asked = new Set<string>();
    const top = id("a");
    const forest = forestOf({
      rows: [row(top)],
      extra: [],
      look: (f) => (asked.add(f), f === top ? ready(issue({ status: "split", children: Array.from({ length: N }, (_, i) => ({ number: i, form: kid(i) })) })) : { look: "loading", root: {} }),
    });
    expect(forest.roots[0]!.children).toHaveLength(CHILDREN_CAP);
    expect(forest.roots[0]!.dropped).toBe(N - CHILDREN_CAP);
    expect(asked.size).toBe(CHILDREN_CAP + 1);
    expect(asked.has(kid(CHILDREN_CAP))).toBe(false);
  });

  it("follows at most FOREST_CAP pieces across the whole forest, nearest the roots first, and counts the rest", () => {
    const top = id("a");
    const mid = (i: number): string => "@7e1a" + String(i).padStart(28, "0");
    const bogus = (i: number, j: number): string => "@deadbeef" + String(i * 1000 + j).padStart(24, "0");
    const forms: Forms = { [top]: issue({ status: "split", children: Array.from({ length: CHILDREN_CAP }, (_, i) => ({ number: i, form: mid(i) })) }) };
    for (let i = 0; i < CHILDREN_CAP; i++) forms[mid(i)] = issue({ k: i, status: "split", parent_form: top, children: Array.from({ length: CHILDREN_CAP }, (_, j) => ({ number: j, form: bogus(i, j) })) });
    const asked = new Set<string>();
    const look = lookIn(forms);
    const forest = forestOf({ rows: [row(top)], extra: [], look: (f) => (asked.add(f), look(f)) });
    expect(asked.size).toBe(FOREST_CAP);
    expect(forest.roots[0]!.children).toHaveLength(CHILDREN_CAP);
    const funded = Math.ceil((FOREST_CAP - 1 - CHILDREN_CAP) / CHILDREN_CAP);
    expect(forest.byKey.get(mid(0))!.children).toHaveLength(CHILDREN_CAP);
    expect(forest.byKey.get(mid(funded))).toMatchObject({ children: [], unfunded: CHILDREN_CAP });
    expect(forest.unfunded).toBe(CHILDREN_CAP * CHILDREN_CAP + CHILDREN_CAP + 1 - FOREST_CAP);
  });

  it("follows only roots rows whose form is a form id, and draws the rest as roots that name the problem", () => {
    const asked: string[] = [];
    const look = lookIn({ [id("a")]: issue({}) });
    const rows = [row(id("a")), { ...row("@short", "short"), status: "split" }, row("c0ffee00000000000000000000000061", "bare")];
    const forest = forestOf({ rows, extra: ["@NOT-AN-ID"], look: (f) => (asked.push(f), look(f)) });
    expect(new Set(asked)).toEqual(new Set([id("a")]));
    expect(forest.roots.map((r) => [r.form, r.kind, r.problem, r.topic])).toEqual([
      [id("a"), "issue", undefined, "tessera"],
      [undefined, "unlinked", "badform", "short"],
      [undefined, "unlinked", "badform", "bare"],
    ]);
    expect(new Set(forest.roots.map((r) => r.key)).size).toBe(3);
    expect(forest.byKey.get("entry::1")).toMatchObject({ status: "split" });
  });

  it("counts roots rows against the forest budget and follows no row past it", () => {
    const rows = Array.from({ length: 10 }, (_, i) => row("@feedface" + String(i).padStart(24, "0")));
    const asked = new Set<string>();
    const forest = forestOf({ rows, extra: [], look: (f) => (asked.add(f), ready(issue({}))), cap: 4 });
    expect(asked.size).toBe(4);
    expect(forest.roots).toHaveLength(4);
    expect(forest.unfunded).toBe(6);
  });

  it("names a root row whose form is refused", () => {
    const forest = forestOf({ rows: [{ ...row(id("locked")), status: "split" }], extra: [], look: lookIn({ [id("locked")]: { look: "refused", root: {} } }) });
    expect(forest.roots[0]).toMatchObject({ key: id("locked"), problem: "refused", topic: "tessera", status: "split" });
    expect(forest.problems).toHaveLength(1);
  });

  it("names a form with no praxis keys as malformed", () => {
    const forest = forestOf({ rows: [row(id("odd"))], extra: [], look: lookIn({ [id("odd")]: { title: "not an issue" } }) });
    expect(forest.roots[0]).toMatchObject({ problem: "malformed", children: [] });
  });

  it("refuses a cycle: the form that would reappear under itself is drawn as a leaf and named", () => {
    const forms: Forms = {
      [id("a")]: issue({ status: "split", children: [{ number: 1, form: id("b") }] }),
      [id("b")]: issue({ k: 1, status: "split", children: [{ number: 2, form: id("a") }] }),
    };
    const forest = forestOf({ rows: [row(id("a"))], extra: [], look: lookIn(forms) });
    const again = forest.roots[0]!.children[0]!.children[0]!;
    expect(again).toMatchObject({ form: id("a"), problem: "cycle", children: [] });
    expect(again.key).not.toBe(id("a"));
    expect(forest.byKey.get(id("a"))).toBe(forest.roots[0]);
    expect(forest.problems).toEqual([again]);
    expect(countsOf(forest).total).toBe(2);
  });

  it("refuses a form reached by two parents the second time", () => {
    const forms: Forms = {
      [id("a")]: issue({ status: "split", children: [{ number: 1, form: id("c") }, { number: 2, form: id("c") }] }),
      [id("c")]: issue({ k: 1 }),
    };
    const forest = forestOf({ rows: [row(id("a"))], extra: [], look: lookIn(forms) });
    expect(forest.roots[0]!.children.map((c) => c.problem)).toEqual([undefined, "twice"]);
    expect(new Set(forest.roots[0]!.children.map((c) => c.key)).size).toBe(2);
  });

  it("starts from extra forms outside the roots, once", () => {
    const forms: Forms = { [id("a")]: issue({ status: "split", children: [{ number: 1, form: id("b") }] }), [id("b")]: issue({ k: 1, parent_form: id("a") }) };
    const forest = forestOf({ rows: [row(id("a"))], extra: [id("a"), id("b")], look: lookIn(forms) });
    expect(forest.roots.map((r) => r.key)).toEqual([id("a")]);
    const lone = forestOf({ rows: [], extra: [id("b")], look: lookIn(forms) });
    expect(lone.roots.map((r) => r.key)).toEqual([id("b")]);
  });

  it("flags a pending id under a second parent as twice, so no two nodes share a key", () => {
    const pending = { id: "c0ffee990001", state: "pending", k: 1, summary: "same id", status: "claimed" };
    const forms: Forms = { [id("a")]: issue({ status: "split", children: [pending] }), [id("b")]: issue({ status: "split", children: [pending] }) };
    const forest = forestOf({ rows: [row(id("a")), row(id("b"))], extra: [], look: lookIn(forms) });
    const [first, second] = forest.roots.map((r) => r.children[0]!);
    expect(first).toMatchObject({ key: "pending:c0ffee990001", kind: "pending", problem: undefined });
    expect(second).toMatchObject({ kind: "pending", problem: "twice" });
    expect(second!.key).not.toBe(first!.key);
    expect(forest.byKey.get("pending:c0ffee990001")).toBe(first);
  });

  it("folds a chain 20000 deep without running out of stack", () => {
    const forms: Forms = {};
    const N = 20000;
    for (let i = 0; i < N; i++) forms[id("n" + i)] = issue({ status: "split", children: i + 1 < N ? [{ number: i + 1, form: id("n" + (i + 1)) }] : [] });
    const forest = forestOf({ rows: [row(id("n0"))], extra: [], look: lookIn(forms), cap: N });
    expect(forest.byKey.get(id("n" + (N - 1)))).toMatchObject({ depth: N - 1, problem: undefined });
    expect(forest.problems).toEqual([]);
    expect(rowsOf(forest, new Map(Array.from({ length: N }, (_, i) => [id("n" + i), true] as const)))).toHaveLength(N);
  });

  it("hangs an issue 0 under the piece its parent_form names, though no children[] lists it", () => {
    const forms: Forms = {
      [id("top")]: issue({ status: "split", children: [{ number: 2, k: 1, form: id("piece") }] }),
      [id("piece")]: issue({ k: 1, parent_form: id("top") }),
      [id("nested")]: issue({ k: 0, parent_form: id("piece"), topic: "nested" }),
    };
    const forest = forestOf({ rows: [row(id("nested"), "nested"), row(id("top"))], extra: [], look: lookIn(forms) });
    expect(forest.roots.map((r) => r.key)).toEqual([id("top")]);
    expect(forest.byKey.get(id("nested"))).toMatchObject({ parent: id("piece"), depth: 2, problem: undefined });
    expect(forest.problems).toEqual([]);
  });

  it("keeps an issue 0 whose parent is not in the forest as a root", () => {
    const forms: Forms = { [id("nested")]: issue({ k: 0, parent_form: id("elsewhere") }) };
    const forest = forestOf({ rows: [row(id("nested"))], extra: [], look: lookIn(forms) });
    expect(forest.roots.map((r) => r.key)).toEqual([id("nested")]);
    expect(forest.problems).toEqual([]);
  });

  it("keeps a root of another repo's roots where it is when an issue lists it, and names the claim", () => {
    const forms: Forms = {
      [id("a")]: issue({ status: "split", children: [{ number: 5, k: 1, form: id("other") }] }),
      [id("other")]: issue({ k: 0, topic: "other repo" }),
    };
    const forest = forestOf({ rows: [row(id("a")), row(id("other"), "other repo")], extra: [], look: lookIn(forms) });
    expect(forest.roots.map((r) => r.key)).toEqual([id("a"), id("other")]);
    const claim = forest.roots[0]!.children[0]!;
    expect(claim).toMatchObject({ form: id("other"), problem: "elsewhere", children: [] });
    expect(claim.key).not.toBe(id("other"));
    expect(forest.byKey.get(id("other"))).toBe(forest.roots[1]);
    expect(forest.problems).toEqual([claim]);
    expect(countsOf(forest).total).toBe(2);
  });

  it("hangs a child under the parent its own parent_form names, whoever else lists it first", () => {
    const forms: Forms = {
      [id("thief")]: issue({ status: "split", children: [{ number: 9, k: 1, form: id("b") }] }),
      [id("a")]: issue({ status: "split", children: [{ number: 2, k: 1, form: id("b") }] }),
      [id("b")]: issue({ k: 1, parent_form: id("a"), summary: "mine" }),
    };
    const forest = forestOf({ rows: [row(id("thief")), row(id("a"))], extra: [], look: lookIn(forms) });
    expect(forest.byKey.get(id("b"))).toMatchObject({ parent: id("a"), problem: undefined, summary: "mine" });
    expect(forest.roots[0]!.children[0]).toMatchObject({ form: id("b"), problem: "elsewhere" });
    expect(forest.problems.map((p) => [p.form, p.problem])).toEqual([[id("b"), "elsewhere"]]);
  });

  it("draws a child whose parent_form names a form outside the tree under its lister, flagged, with its pieces", () => {
    const forms: Forms = {
      [id("a")]: issue({ status: "split", children: [{ number: 1, k: 1, form: id("b") }] }),
      [id("b")]: issue({ k: 1, status: "split", parent_form: id("stale"), children: [{ number: 2, k: 1, form: id("c") }] }),
      [id("c")]: issue({ k: 1, parent_form: id("b") }),
    };
    const forest = forestOf({ rows: [row(id("a"))], extra: [], look: lookIn(forms) });
    expect(forest.byKey.get(id("b"))).toMatchObject({ parent: id("a"), problem: "drifted" });
    expect(forest.byKey.get(id("c"))).toMatchObject({ parent: id("b"), problem: undefined, depth: 2 });
    expect(forest.problems.map((p) => [p.form, p.problem])).toEqual([[id("b"), "drifted"]]);
    expect(countsOf(forest).total).toBe(3);
  });

  it("draws a child whose parent_form names a form in the tree that does not list it under its lister, flagged", () => {
    const forms: Forms = {
      [id("a")]: issue({ status: "split", children: [{ number: 1, k: 1, form: id("b") }, { number: 2, k: 2, form: id("other") }] }),
      [id("other")]: issue({ k: 2, parent_form: id("a") }),
      [id("b")]: issue({ k: 1, parent_form: id("other") }),
    };
    const forest = forestOf({ rows: [row(id("a"))], extra: [], look: lookIn(forms) });
    expect(forest.byKey.get(id("b"))).toMatchObject({ parent: id("a"), problem: "drifted" });
    expect(forest.byKey.get(id("other"))!.children).toEqual([]);
  });

  it("draws every form it reached at least once, even when two forms each name the other as parent", () => {
    const forms: Forms = {
      [id("s")]: issue({ status: "split", children: [{ number: 1, k: 1, form: id("x") }] }),
      [id("x")]: issue({ k: 1, parent_form: id("y"), status: "split", children: [{ number: 2, k: 1, form: id("y") }] }),
      [id("y")]: issue({ k: 1, parent_form: id("x"), status: "split", children: [{ number: 3, k: 1, form: id("x") }] }),
    };
    const forest = forestOf({ rows: [row(id("s"))], extra: [], look: lookIn(forms) });
    for (const f of ["s", "x", "y"]) expect(forest.byKey.get(id(f))?.problem).toBeUndefined();
    expect(countsOf(forest).total).toBe(3);
  });

  it("draws a form with no parent_form that two forms list as a root of its own, whatever order the roots rows come in", () => {
    const forms: Forms = {
      [id("a")]: issue({ status: "split", children: [{ number: 1, k: 1, form: id("b") }] }),
      [id("hostile")]: issue({ status: "split", children: [{ number: 9, k: 1, form: id("b") }] }),
      [id("b")]: issue({ k: 1, summary: "contested" }),
    };
    for (const rows of [[row(id("hostile")), row(id("a"))], [row(id("a")), row(id("hostile"))]]) {
      const forest = forestOf({ rows, extra: [], look: lookIn(forms) });
      expect(forest.byKey.get(id("b"))).toMatchObject({ parent: undefined, depth: 0, problem: undefined });
      expect(forest.roots.map((r) => r.key)).toEqual([...rows.map((r) => r.form), id("b")]);
      for (const claimer of [id("a"), id("hostile")]) expect(forest.byKey.get(claimer)!.children.map((c) => c.problem)).toEqual(["elsewhere"]);
      expect(countsOf(forest).total).toBe(3);
    }
  });

  it("keeps a claim on a form with no parent_form that no roots row lists", () => {
    const forms: Forms = { [id("a")]: issue({ status: "split", children: [{ number: 5, k: 1, form: id("b") }] }), [id("b")]: issue({ k: 1 }) };
    const forest = forestOf({ rows: [row(id("a"))], extra: [], look: lookIn(forms) });
    expect(forest.byKey.get(id("b"))).toMatchObject({ parent: id("a"), problem: undefined });
  });

  it("does not hang a node twice when its parent lists it and its parent_form names the parent", () => {
    const forms: Forms = { [id("a")]: issue({ status: "split", children: [{ number: 1, form: id("b") }] }), [id("b")]: issue({ k: 0, parent_form: id("a") }) };
    const forest = forestOf({ rows: [row(id("b")), row(id("a"))], extra: [], look: lookIn(forms) });
    expect(forest.roots[0]!.children.map((c) => c.key)).toEqual([id("b")]);
    expect(forest.problems).toEqual([]);
  });

  it("reads the work-order keys: owner, lane, queue and blocked_by, and draws the queue state when praxis has no status", () => {
    const queue = { form: "@c0de0101", entry: "c0ffee0001", state: "review", priority: 2, attention: "gluck", state_at: "2026-12-06T10:00:00Z" };
    const forms: Forms = {
      [id("a")]: { praxis: { topic: "plain", k: 0, n: 1, summary: "a plain form", owner: "Widget Engineer", lane: "c0ffee00c0ffee00c0ffee00c0ffee00", queue, blocked_by: [id("b"), 7, "not a form"] } },
      [id("b")]: issue({ status: "claimed" }),
    };
    const forest = forestOf({ rows: [row(id("a")), row(id("b"))], extra: [], look: lookIn(forms) });
    expect(forest.byKey.get(id("a"))).toMatchObject({
      status: "review",
      owner: "Widget Engineer",
      lane: "c0ffee00c0ffee00c0ffee00c0ffee00",
      queue: { form: "@c0de0101", entry: "c0ffee0001", state: "review", priority: "2", attention: "gluck", stateAt: "2026-12-06T10:00:00Z" },
      blockedBy: [id("b")],
    });
    expect(forest.byKey.get(id("b"))).toMatchObject({ status: "claimed", owner: "", lane: "", queue: undefined, blockedBy: [] });
    expect(blocksOf(forest).get(id("b"))).toEqual([id("a")]);
  });

  it("a blocked_by list of 30000 repeats of one form names its blocker once and stays linear", () => {
    const forms: Forms = {
      [id("a")]: { praxis: { topic: "plain", k: 0, n: 1, summary: "hostile", blocked_by: Array.from({ length: 30000 }, () => id("b")) } },
      [id("b")]: issue({ status: "claimed" }),
    };
    const forest = forestOf({ rows: [row(id("a")), row(id("b"))], extra: [], look: lookIn(forms) });
    const started = performance.now();
    const blocks = blocksOf(forest);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(blocks.get(id("b"))).toEqual([id("a")]);
  });

  it("keeps praxis.status over the queue state when both are there", () => {
    const forest = forestOf({ rows: [row(id("a"))], extra: [], look: lookIn({ [id("a")]: issue({ status: "pr-open", queue: { form: id("q"), state: "in-progress" } }) }) });
    expect(forest.roots[0]!.status).toBe("pr-open");
  });

  it("counts issues by status in order of a normal run and counts pending ones", () => {
    const forms: Forms = {
      [id("a")]: issue({ status: "split", children: [{ id: "aa", state: "pending", summary: "p", status: "claimed" }, { number: 2, form: id("b") }] }),
      [id("b")]: issue({ k: 2, status: "done" }),
    };
    const forest = forestOf({ rows: [row(id("a"))], extra: [], look: lookIn(forms) });
    expect(countsOf(forest)).toEqual({ total: 3, pending: 1, byStatus: [["claimed", 1], ["split", 1], ["done", 1]] });
  });
});

describe("climbing to the top", () => {
  it("follows parent_form up to the form with none", () => {
    const forms: Forms = { [id("c")]: issue({ parent_form: id("b") }), [id("b")]: issue({ parent_form: id("a") }), [id("a")]: issue({}) };
    expect(topOf(id("c"), lookIn(forms))).toBe(id("a"));
  });

  it("reads the parent from praxis only: an ebac form's own parent_form is its critic's register", () => {
    const forms: Forms = { [id("a")]: { ...issue({}), parent_form: id("register") }, [id("register")]: { rows: [] } };
    expect(topOf(id("a"), lookIn(forms))).toBe(id("a"));
  });

  it("stops below a parent_form that is not a form id, and does not read it", () => {
    const asked: string[] = [];
    const look = lookIn({ [id("c")]: issue({ parent_form: "@../../etc" }) });
    expect(topOf(id("c"), (f) => (asked.push(f), look(f)))).toBe(id("c"));
    expect(asked).toEqual([id("c")]);
  });

  it("stops at a form it cannot read and at a cycle", () => {
    expect(topOf(id("c"), lookIn({ [id("c")]: issue({ parent_form: id("hidden") }) }))).toBe(id("hidden"));
    expect(topOf(id("a"), lookIn({ [id("a")]: issue({ parent_form: id("b") }), [id("b")]: issue({ parent_form: id("a") }) }))).toBe(id("b"));
  });
});

describe("the roots form", () => {
  it("reads rows from a rows array or from keyed rows, newest first, and skips what is not a row", () => {
    const a = { form: id("a"), topic: "one", status: "split", updated_at: "2026-01-01T00:00:00Z" };
    const b = { form: id("b"), topic: "two", status: "claimed", updated_at: "2026-02-01T00:00:00Z" };
    expect(rootRowsOf({ rows: [a, b, "stray", { topic: "no form" }] }).map((r) => r.form)).toEqual([id("b"), id("a")]);
    expect(rootRowsOf({ x1: a, x2: b, note: "hello" }).map((r) => r.form)).toEqual([id("b"), id("a")]);
    expect(rootRowsOf({})).toEqual([]);
  });
});

describe("what is shown", () => {
  const forms: Forms = {
    [id("a")]: issue({ status: "split", children: [{ number: 1, form: id("b") }, { number: 2, form: id("c") }] }),
    [id("b")]: issue({ k: 1, status: "split", children: [{ number: 3, form: id("d") }] }),
    [id("c")]: issue({ k: 2, status: "done", children: [{ number: 4, form: id("e") }] }),
    [id("d")]: issue({ k: 1 }),
    [id("e")]: issue({ k: 1, status: "done" }),
  };
  const forest = forestOf({ rows: [row(id("a"))], extra: [], look: lookIn(forms) });

  it("opens a root under way and folds everything below the first level", () => {
    expect(rowsOf(forest, new Map()).map((n) => n.key)).toEqual([id("a"), id("b"), id("c")]);
    expect(openByDefault(forest.byKey.get(id("b"))!)).toBe(false);
    expect(openByDefault(forest.byKey.get(id("c"))!)).toBe(false);
  });

  it("folds a settled root", () => {
    const done = forestOf({ rows: [row(id("e"))], extra: [], look: lookIn({ [id("e")]: issue({ status: "done", children: [{ number: 1, form: id("d") }] }), [id("d")]: issue({ k: 1 }) }) });
    expect(rowsOf(done, new Map()).map((n) => n.key)).toEqual([id("e")]);
  });

  it("lets a choice override the default", () => {
    expect(rowsOf(forest, new Map([[id("a"), false]])).map((n) => n.key)).toEqual([id("a")]);
    expect(rowsOf(forest, new Map([[id("b"), true]])).map((n) => n.key)).toEqual([id("a"), id("b"), id("d"), id("c")]);
    expect(rowsOf(forest, new Map([[id("c"), true]])).map((n) => n.key)).toEqual([id("a"), id("b"), id("c"), id("e")]);
  });

  it("names the trail from a node up to its root, nearest first", () => {
    expect(trailOf(forest, id("e"))).toEqual([id("c"), id("a")]);
    expect(trailOf(forest, id("a"))).toEqual([]);
    expect(trailOf(forest, id("nowhere"))).toEqual([]);
  });
});

describe("how a bound form reads", () => {
  const base: Pick<BoundFormState, "ready" | "phase" | "refusal" | "root" | "error"> = { ready: false, phase: "loading", refusal: undefined, root: {}, error: undefined };
  it("maps phases to what the page can say", () => {
    expect(lookOf({ ...base, phase: "loading" }).look).toBe("loading");
    expect(lookOf({ ...base, ready: true, root: { a: 1 } }).look).toBe("ready");
    expect(lookOf({ ...base, phase: "gone" }).look).toBe("gone");
    expect(lookOf({ ...base, phase: "failed", error: "no grant names this form" }).look).toBe("refused");
    expect(lookOf({ ...base, phase: "failed", error: "figaro: form @c0ffee01 not found" }).look).toBe("gone");
    expect(lookOf({ ...base, phase: "failed", error: "figaro.form: example-principal holds no role here" }).look).toBe("refused");
    expect(lookOf({ ...base, phase: "failed", error: "figaro.form: upstream reset" }).look).toBe("failed");
    expect(lookOf({ ...base, phase: "failed", error: "figaro.form: aria @c0ffee01 not found" }).look).toBe("gone");
    expect(lookOf({ ...base, phase: "incompatible" }).look).toBe("unreadable");
    expect(lookOf({ ...base, refusal: { key: "", kind: "denied", reason: "" } as never }).look).toBe("refused");
  });
});
