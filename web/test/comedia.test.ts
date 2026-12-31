import type { TreeNode, TreeState } from "figaro-forms/aria";
import { describe, expect, it } from "vitest";
import { anyRootTree, resolveRoot } from "../src/comedia/any-root";
import { everythingTree } from "../src/comedia/everything";
import { lookIn } from "../src/comedia/look";
import { parsePlace, placeHash } from "../src/comedia/route";
import type { FormRead } from "../src/order/drawn";

const node = (o: Partial<TreeNode> & { id: string }): TreeNode => ({ kind: "aria", label: o.id, roleName: undefined, target: undefined, handle: undefined, mantra: undefined, parent: undefined, children: [], daemon: "d", state: "idle", status: "live", roles: [], cwd: undefined, activeAt: undefined, ctx: undefined, ctxLimit: undefined, reapsAt: undefined, bound: false, ...o });
const form = (n: number) => "@7e1a" + String(n).padStart(28, "0");
const named = (id: string, name: string, target?: string) => node({ id, kind: "role", roleName: name, target, state: "form" });
const tree = (...nodes: TreeNode[]): TreeState => ({ ready: true, freshness: "current", error: undefined, daemons: [], roots: [], more: 0, nodes: new Map(nodes.map((n) => [n.id, n])), reaped: new Map() });
const reader = (forms: Record<string, object>, mute: string[] = [], asked: string[] = []) => (id: string): FormRead => {
  asked.push(id);
  if (mute.includes(id)) return { look: "loading" };
  return forms[id] ? { look: "ready", root: forms[id] as Record<string, unknown> } : { look: "gone" };
};
const NOW = Date.parse("2026-01-05T12:00:00Z");
const seat = (up?: number) => ({ chartered: { root: form(1), ...(up && { "reports-to": form(up) }) } });
const entry = (title: string, more: object = {}) => ({ form: form(9), title, type: "WORK", state: "NEW", priority: "NEXT", asked_at: "2026-01-05T08:00:00Z", ...more });
const outline = (t: { nodes: readonly { id: string; title: string; parent?: string }[] }) => {
  const title = new Map(t.nodes.map((n) => [n.id, n.title]));
  return Object.fromEntries(t.nodes.map((n) => [n.title, n.parent && title.get(n.parent)]));
};

describe("everything on one canvas", () => {
  const forms = { [form(1)]: seat(), [form(2)]: seat(1), [form(5)]: { august_index: { owner: { form: form(2), name: "Mill Lead" }, issues: { a: entry("Dig"), b: entry("Sow", { parent: form(9) + "#a" }) } } } };
  const others = Array.from({ length: 900 }, (_, i) => named("@beef" + String(i).padStart(4, "0"), "form " + i));
  const whole = tree(named(form(1), "Miller", "m"), named(form(2), "Mill Lead", "l"), named(form(5), "august index Mill Lead"), node({ id: "m" }), node({ id: "l" }), ...others);

  it("hangs a queue under its seat and the issues under it, and reads nothing it need not", () => {
    const asked: string[] = [];
    const t = everythingTree(whole, reader(forms, [], asked), NOW, new Set());
    expect(outline(t)).toEqual({ Miller: undefined, "Mill Lead": "Miller", Queue: "Mill Lead", Dig: "Queue", Sow: "Dig" });
    expect(new Set(asked)).toEqual(new Set([form(1), form(2), form(5)]));
  });

  it("leaves out a queue that is not read yet while nobody knows whose it is", () => {
    const odd = tree(named(form(1), "Miller", "m"), named(form(5), "august index of somebody"), node({ id: "m" }));
    expect(outline(everythingTree(odd, reader(forms, [form(5)]), NOW, new Set()))).toEqual({ Miller: undefined });
  });

  it("keeps the order things stood in, whatever comes late", () => {
    const stood = [form(2), form(1)];
    const ids = (mute: string[]) => everythingTree(whole, reader(forms, mute), NOW, new Set(), stood).nodes.map((n) => n.id);
    expect(ids([]).slice(0, 2)).toEqual(stood);
    expect(ids([form(5)]).slice(0, 2)).toEqual(stood);
  });

  it("gives each kind its face, with the numbers of its own", () => {
    const t = everythingTree(whole, reader(forms), NOW, new Set());
    expect(Object.fromEntries(t.nodes.map((n) => [n.title, n.face]))).toEqual({
      Miller: { kind: "seat" },
      "Mill Lead": { kind: "seat" },
      Queue: { kind: "queue", open: 2, now: 0 },
      Dig: { kind: "issue", done: 0, of: 1 },
      Sow: { kind: "issue" },
    });
  });

  it("keeps a seat and its queue where they are when reading its form fails", () => {
    const read = reader(forms);
    const t = everythingTree(whole, (id) => (id === form(2) ? { look: "unreadable" } : read(id)), NOW, new Set());
    expect(outline(t)).toMatchObject({ "Mill Lead": "Miller", Queue: "Mill Lead" });
  });

  it("draws every seat and its queue while their forms do not answer", () => {
    const t = everythingTree(whole, reader(forms, [form(2), form(5)]), NOW, new Set());
    expect(outline(t)).toEqual({ Miller: undefined, "Mill Lead": "Miller", Queue: "Mill Lead" });
    expect(t.nodes.every((n) => n.fault === undefined)).toBe(true);
  });
});

describe("any form as the root", () => {
  const t = tree(named(form(7), "The Mill Book"), named(form(8), "wheel notes"), node({ id: "c0de1111bbbb2222", handle: "tall-oak", children: ["cccc"] }), node({ id: "cccc", mantra: "Mend it" }));

  it("is found by its name, its handle or the start of its id", () => {
    expect(resolveRoot(t, "the-mill-book")).toBe(form(7));
    expect(resolveRoot(t, "tall-oak")).toBe("c0de1111bbbb2222");
    expect(resolveRoot(t, "c0de1111")).toBe("c0de1111bbbb2222");
    expect(resolveRoot(t, form(7))).toBe(form(7));
  });

  it("shows what is in it, follows a form it names only when opened, and stops at a ring", () => {
    const forms = { [form(7)]: { title: "Book", pages: { one: { text: "x" }, two: {} }, see: form(8), system: { secret: 1 } }, [form(8)]: { back: form(7) } };
    const shut = anyRootTree(t, form(7), reader(forms), NOW, new Set());
    expect(outline(shut)).toEqual({ "The Mill Book": undefined, pages: "The Mill Book", one: "pages", two: "pages", "see: wheel notes": "The Mill Book" });
    expect(shut.nodes.at(-1)!.more).toBe(1);
    expect(JSON.stringify([...shut.details.values()].map((d) => d(NOW)))).not.toContain("secret");
    const open = anyRootTree(t, form(7), reader(forms), NOW, new Set([form(8)]));
    expect(open.nodes.at(-1)).toMatchObject({ title: "back: The Mill Book", parent: form(8), state: { word: "shown elsewhere" } });
  });

  it("prints no secret among the facts of a card", () => {
    const forms = { [form(7)]: { "api-token": "shh", list: [{ authorization: "shh", town: "Seville" }], tokens: { mill: "shh" } } };
    const { details } = anyRootTree(t, form(7), reader(forms), NOW, new Set());
    const said = JSON.stringify([...details.values()].map((d) => d(NOW)));
    expect(said).toContain("Seville");
    expect(said).not.toContain("shh");
  });

  it("shows a figaro with its children, and an issue or an index as what it is", () => {
    expect(outline(anyRootTree(t, "c0de1111bbbb2222", reader({}), NOW, new Set()))).toEqual({ "tall-oak": undefined, "Mend it": "tall-oak" });
    const issue = { [form(3)]: { august: { id: "a", title: "Dig", state: "NEW", type: "WORK" } } };
    expect(anyRootTree(t, form(3), reader(issue), NOW, new Set()).nodes[0]!.title).toBe("Dig");
    expect(anyRootTree(t, form(4), reader({}), NOW, new Set()).nodes[0]!.state.word).toBe("not found");
  });
});

it("keeps an address, and leaves the old pages theirs", () => {
  expect(parsePlace(placeHash("mill-lead", "a b"))).toEqual({ store: "local", root: "mill-lead", node: "a b" });
  expect(parsePlace("")!.root).toBe("all");
  expect(parsePlace("#/asks")).toBeUndefined();
  expect(parsePlace("#/tree/queue")).toBeUndefined();
});

it("takes from a ui block only what it knows", () => {
  expect(lookIn({ ui: { color: "#3a6b2e", layout: "down", x: 4, y: 5, icon: "<b>" } })).toEqual({ color: "#3a6b2e", layout: "down", x: 4, y: 5 });
  expect(lookIn({ ui: { color: "red; background: url(x)", layout: "round", x: 4, y: "5" } })).toBeUndefined();
  expect(lookIn({ ui: "green" })).toBeUndefined();
});
