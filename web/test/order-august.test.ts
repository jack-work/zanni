import { describe, expect, it } from "vitest";
import world from "./fixtures/august-stored.json";
import { augustTree, queueTree } from "../src/order/august";
import type { FormRead } from "../src/order/drawn";

// fixtures/august-stored.json is august testdata/stored.json of 2026-12-28; every name in it is made up.

const NOW = Date.parse("2026-01-05T12:00:00Z");
const HOUR = 3_600_000;
const form = (n: number) => "@" + n.toString(16).padStart(32, "0");

type Forms = Record<string, unknown>;
const reader = (forms: Forms) => (id: string): FormRead => {
  const root = forms[id];
  return root ? { look: "ready", root: root as Record<string, unknown> } : { look: "gone" };
};
const tree = (forms: Forms, root = form(1), now = NOW) => augustTree(root, reader(forms), now);
const issue = (id: string, more: object = {}) => ({ id, type: "WORK", title: "Piece " + id, state: "NEW", priority: "NEXT", ...more });
const faults = (t: ReturnType<typeof tree>) => t.nodes.filter((n) => n.fault).map((n) => [n.parent, n.fault]);

describe("one August issue as a tree", () => {
  it("reads the made-up world: inline items, a review, and a child on its own form", () => {
    const t = tree(world, "@c0de0000000000000000000000000b01");
    expect(t.nodes.map((n) => [n.id.slice(-2), n.parent?.slice(-2), n.state.word])).toEqual([
      ["b1", undefined, "claimed"],
      ["b2", "b1", "done"],
      ["b3", "b1", "new"],
      ["b4", "b1", "new"],
      ["b5", "b1", "asks for changes"],
    ]);
    expect(t.nodes[0]).toMatchObject({ who: "Mill Lead", tags: [{ word: "now" }, { word: "2 of 4" }] });
  });

  it("stops at a ring and says so", () => {
    const t = tree({
      [form(1)]: { august: issue("a", { children: { b: { form: form(2) } } }) },
      [form(2)]: { august: issue("b", { children: { a: { form: form(1) } } }) },
    });
    expect(t.nodes).toHaveLength(3);
    expect(faults(t)).toEqual([["b", "in a ring"]]);
  });

  it("draws a child listed twice once, and names the second place", () => {
    const t = tree({
      [form(1)]: { august: issue("a", { children: { b: { form: form(2) }, c: { form: form(3) } } }) },
      [form(2)]: { august: issue("b", { children: { d: { form: form(4) } } }) },
      [form(3)]: { august: issue("c", { children: { d: { form: form(4) } } }) },
      [form(4)]: { august: issue("d") },
    });
    expect(new Set(t.nodes.map((n) => n.id)).size).toBe(t.nodes.length);
    expect(t.nodes.filter((n) => n.id === "d")).toHaveLength(1);
    expect(faults(t)).toEqual([["c", "shown elsewhere"]]);
  });

  it("keeps the rest when a form is closed, missing or no form id", () => {
    const forms: Forms = { [form(1)]: { august: issue("a", { children: { b: { form: form(2) }, c: { form: form(3) }, d: { form: "../../etc" }, e: { item: issue("e") } } }) } };
    const asked: string[] = [];
    const t = augustTree(form(1), (id) => (asked.push(id), id === form(2) ? { look: "refused" } : reader(forms)(id)), NOW);
    expect(t.nodes.map((n) => [n.id, n.fault])).toEqual([["a", undefined], ["b", "closed to you"], ["c", "not found"], ["d", "not a form id"], ["e", undefined]]);
    expect(asked).not.toContain("../../etc");
  });

  it("gives at most its limit and counts what it left", () => {
    const children = Object.fromEntries(Array.from({ length: 5200 }, (_, i) => ["k" + i, { item: issue("k" + i) }]));
    const t = tree({ [form(1)]: { august: issue("a", { children }) } });
    expect(t.nodes).toHaveLength(5000);
    expect(t.left).toBe(201);
  });

  it("counts a claim that ran out as new, with nothing written, and names the moment", () => {
    const until = NOW + HOUR;
    const forms = { [form(1)]: { august: issue("a", { state: "CLAIMED", claim: { by: { role: { name: "Stone Lane" } }, until: new Date(until).toISOString() } }) } };
    const before = tree(forms);
    expect(before.nodes[0]).toMatchObject({ state: { word: "claimed" }, who: "Stone Lane" });
    expect(before.nextAt).toBe(until);
    const after = tree(forms, form(1), until);
    expect(after.nodes[0]).toMatchObject({ state: { word: "new" }, tags: [{ word: "claim ran out" }] });
    expect(after.nodes[0]!.who).toBeUndefined();
  });

  it("draws work that waits for a reader as a state of its own, whose claim does not run out", () => {
    const offered = { kind: "LOG", value: "mill/wheel.log" };
    const claim = { by: { role: { name: "Stone Lane" } }, until: "2026-01-05T11:00:00Z" };
    const one = tree({ [form(1)]: { august: issue("a", { state: "REVIEW", claim, offered }) } });
    expect(one.nodes[0]).toMatchObject({ state: { word: "to be read", tone: "waiting" }, who: "Stone Lane" });
    expect(one.nodes[0]!.tags).toBeUndefined();
    expect(one.nextAt).toBe(Infinity);
    expect(one.details.get("a")!(NOW).facts).toContainEqual({ name: "to read", value: "mill/wheel.log" });
    const entry = { form: form(9), title: "Dig", type: "WORK", state: "REVIEW", priority: "NEXT", asked_at: "2026-01-05T08:00:00Z", holder: claim.by, until: claim.until, offered };
    const queue = queueTree({ forms: [form(1)], as: "owners" }, reader({ [form(1)]: { august_index: { issues: { a: entry } } } }), NOW);
    expect(queue.nodes.map((n) => [n.state.word, n.who])).toEqual([["1 open", undefined], ["to be read", "Stone Lane"]]);
  });

  it("waits for what comes first, and is free when that is closed", () => {
    const kids = (state: string) => ({ [form(1)]: { august: issue("a", { children: { b: { item: issue("b", { state }) }, c: { item: issue("c", { after: [form(1) + "#b"] }) } } }) } });
    expect(tree(kids("NEW")).nodes[2]!.state.word).toBe("waiting");
    expect(tree(kids("CLOSED")).nodes[2]!.state.word).toBe("new");
  });

  it("reads a long text from its own form when the issue is opened, and says why when it can not", () => {
    const root = "@c0de0000000000000000000000000a01";
    const blob = "@c0de0000000000000000000000000c01";
    const asked: string[] = [];
    const from = (forms: Forms) => (id: string) => (asked.push(id), reader(forms)(id));
    const text = (forms: Forms, opened: string[]) => augustTree(root, from(forms), NOW, new Set(opened)).details.get("c0de000000a1")!(NOW).text;
    text(world, []);
    expect(asked).not.toContain(blob);
    expect(text(world, ["c0de000000a1"])).toHaveLength(1400);
    expect(text({ [root]: (world as Forms)[root] }, ["c0de000000a1"])).toContain("not found");
  });
});

describe("a whole queue as a tree", () => {
  const entry = (id: string, more: object = {}) => ({ form: form(9), title: "Entry " + id, type: "WORK", state: "NEW", priority: "NEXT", asked_at: "2026-01-05T08:00:00Z", ...more });
  const index = (issues: object) => ({ august_index: { spec: 1, issues } });
  const draw = (forms: Forms, asked = [form(1)], opened: string[] = []) => queueTree({ forms: asked, as: "plain" }, reader(forms), NOW, new Set(opened));

  it("hangs children across two indexes and keeps their order, the urgent root first", () => {
    const t = draw(
      {
        [form(1)]: index({ a: entry("a", { children: [form(9) + "#c", form(9) + "#b"] }), b: entry("b", { parent: form(9) + "#a" }), z: entry("z", { priority: "NOW" }) }),
        [form(2)]: index({ c: entry("c", { parent: form(9) + "#a", blocks: true }) }),
      },
      [form(1), form(2)],
    );
    expect(t.nodes.map((n) => [n.id, n.parent])).toEqual([["z", undefined], ["a", undefined], ["c", "a"], ["b", "a"]]);
    expect(t.nodes[1]!.state.word).toBe("blocked");
  });

  it("finds the index through the role form, and drops nothing when a parent has left", () => {
    const t = draw({ [form(1)]: { "august-index": form(2) }, [form(2)]: index({ b: entry("b", { parent: form(9) + "#gone" }) }) });
    expect(t.nodes.map((n) => [n.id, n.parent])).toEqual([["b", undefined]]);
  });

  it("frees an entry whose claim ran out, though the index still says claimed", () => {
    const t = draw({ [form(1)]: index({ a: entry("a", { state: "CLAIMED", holder: { role: { name: "Stone Lane" } }, until: "2026-01-05T11:00:00Z" }) }) });
    expect(t.nodes[0]!.state.word).toBe("new");
    expect(t.nodes[0]!.who).toBeUndefined();
  });

  it("reads an issue's own form only when it is opened, an inline item from its parent's", () => {
    const forms = { [form(1)]: index({ a: entry("a"), b: entry("b", { parent: form(9) + "#a" }) }), [form(9)]: { august: issue("a", { text: "Of a.", children: { b: { item: issue("b", { text: "Of b." }) } } }) } };
    const asked: string[] = [];
    const read = (id: string) => (asked.push(id), reader(forms)(id));
    queueTree({ forms: [form(1)], as: "plain" }, read, NOW);
    expect(asked).toEqual([form(1)]);
    const t = queueTree({ forms: [form(1)], as: "plain" }, read, NOW, new Set(["b"]));
    expect(t.details.get("b")!(NOW).text).toBe("Of b.");
  });

  it("says why when an index is closed, missing or no index at all", () => {
    const t = queueTree({ forms: [form(1), form(2), form(3), "x"], as: "plain" }, (id) => (id === form(1) ? { look: "refused" } : reader({ [form(3)]: { name: "Mill" } })(id)), NOW);
    expect(t.nodes.map((n) => n.fault)).toEqual(["closed to you", "not found", "no queue here", "not a form id"]);
  });

  const own = (name: string, role: number, issues: object) => ({ august_index: { spec: 1, owner: { form: form(role), name }, issues } });

  it("draws one branch for each owner, the urgent first, and says which index can not be read", () => {
    const forms = {
      [form(4)]: own("Mill Lead", 1, { a: entry("a", { priority: "LATER" }) }),
      [form(5)]: own("Mill Reader", 2, { b: entry("b", { priority: "NOW" }), c: entry("c", { parent: form(9) + "#a" }) }),
      "@c0ffee0d": own("Wheel Lead", 3, {}),
    };
    const t = queueTree({ forms: [form(4), form(5), form(7), "@c0ffee0d"], as: "owners" }, reader(forms), NOW);
    expect(t.nodes.map((n) => [n.title, n.fault ?? n.state.word, n.parent])).toEqual([
      [form(7), "not found", undefined],
      ["Mill Reader", "2 open", undefined],
      ["Mill Lead", "1 open", undefined],
      ["Wheel Lead", "0 open", undefined],
      ["Entry b", "new", "queue:" + form(5)],
      ["Entry a", "new", "queue:" + form(4)],
      ["Entry c", "new", "a"],
    ]);
  });

  it("takes the index the role form names when an owner has two, and asks no role form otherwise", () => {
    const forms = { [form(1)]: { "august-index": form(5) }, [form(4)]: own("Mill Lead", 1, { a: entry("a") }), [form(5)]: own("Mill Lead", 1, { b: entry("b") }) };
    const asked: string[] = [];
    const read = (id: string) => (asked.push(id), reader(forms)(id));
    const t = queueTree({ forms: [form(4), form(5)], as: "owners" }, read, NOW);
    expect(t.nodes.map((n) => n.id)).toEqual(["queue:" + form(5), "b"]);
    asked.length = 0;
    queueTree({ forms: [form(4)], as: "owners" }, read, NOW);
    expect(asked).toEqual([form(4)]);
  });

  it("counts the branch of an owner in the limit too", () => {
    const issues = Object.fromEntries(Array.from({ length: 30 }, (_, i) => ["k" + i, entry("k" + i)]));
    const t = queueTree({ forms: [form(1)], as: "owners" }, reader({ [form(1)]: index(issues) }), NOW, new Set(), 20);
    expect([t.nodes.length, t.left]).toEqual([20, 11]);
  });

  it("gathers the open questions of every queue, the urgent first, with the issue each belongs to", () => {
    const ask = (id: string, more: object = {}) => entry(id, { type: "QUESTION", answerer: "miller", ...more });
    const forms = { [form(1)]: { "august-index": form(2) }, [form(2)]: index({ a: entry("a"), b: ask("b", { parent: form(9) + "#a" }), c: ask("c", { priority: "NOW" }), d: ask("d", { state: "CLOSED", result: "DONE" }) }) };
    const draw = (f: Forms) => queueTree({ forms: [form(1)], as: "questions" }, reader(f), NOW);
    const t = draw(forms);
    expect(t.nodes.map((n) => [n.id, n.parent, n.state.word])).toEqual([["c", undefined, "asks Miller"], ["b", undefined, "asks Miller"]]);
    expect(t.details.get("b")!(NOW).facts).toContainEqual({ name: "belongs to", value: "Entry a" });
    const two = draw({ ...forms, [form(2)]: index({ b: ask("b"), c: ask("c", { answerer: "baker" }) }) });
    expect(two.nodes.map((n) => [n.title, n.parent])).toEqual([["Miller", undefined], ["Baker", undefined], ["Entry b", "person:miller"], ["Entry c", "person:baker"]]);
  });
});
