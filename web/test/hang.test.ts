import type { TreeItem } from "zanni-react";
import { describe, expect, it } from "vitest";
import { tellBroken } from "../src/comedia/broken";
import { canHang, freed } from "../src/comedia/hang";
import type { FormRead, Work } from "../src/order/drawn";
import { augustTree, queueTree } from "../src/order/august";
import { coveredBy, layPicture } from "../../packages/react/src/tree-picture-layout";

const NOW = Date.parse("2026-01-05T12:00:00Z");
const F = (n: number) => "@7e1a" + String(n).padStart(28, "0");
const issue = (id: string, more: object = {}) => ({ id, type: "WORK", title: "Piece " + id, state: "NEW", priority: "NEXT", ...more });
const read = (forms: Record<string, object>) => (id: string): FormRead => (forms[id] ? { look: "ready", root: forms[id] as Record<string, unknown> } : { look: "gone" });

describe("an issue that hangs under another one now", () => {
  const forms = { [F(1)]: { august: issue("a", { children: { b: { form: F(2) }, c: { form: F(3), moved: true }, d: { item: issue("d", { blocks: true }) } } }) }, [F(2)]: { august: issue("b", { children: { c: { form: F(3) } } }) }, [F(3)]: { august: issue("c") } };

  it("is drawn there once, and not where only a signpost is left", () => {
    const t = augustTree(F(1), read(forms), NOW);
    expect(t.nodes.map((n) => [n.id, n.parent])).toEqual([["a", undefined], ["b", "a"], ["c", "b"], ["d", "a"]]);
    expect(t.works!.get("d")).toEqual({ ref: F(1) + "#d", title: "Piece d", closed: false, blocks: true, broken: [] });
  });

  it("is named by the form it lives on in a queue too", () => {
    const index = { [F(9)]: { august_index: { owner: { form: F(8), name: "Mill Lead" }, issues: { a: { ...issue("a"), form: F(1) } } } } };
    expect(queueTree({ forms: [F(9)], as: "owners" }, read(index), NOW).works!.get("a")!.ref).toBe(F(1) + "#a");
  });
});

describe("where an issue may be hung", () => {
  const node = (id: string, parent?: string): TreeItem => ({ id, title: id, state: { word: "new", tone: "idle" }, ...(parent && { parent }) });
  const nodes = [node("seat"), node("a", "seat"), node("b", "a"), node("c", "b"), node("d", "a"), node("shut", "seat")];
  const items = new Map(nodes.map((n) => [n.id, n]));
  const works = (blocking: string[]) => (id: string): Work | undefined => (id === "seat" ? undefined : { ref: F(1) + "#" + id, title: id, closed: id === "shut", blocks: blocking.includes(id), broken: [] });

  it("is under another open issue, never in a ring, under a seat or where it hangs already", () => {
    const may = (id: string, under: string) => canHang(items, works([]), id, under);
    expect([may("c", "d"), may("c", "a")]).toEqual([true, true]);
    expect([may("a", "c"), may("a", "a"), may("c", "b"), may("c", "seat"), may("seat", "a"), may("c", "shut"), may("shut", "a")]).toEqual(Array(7).fill(false));
  });

  it("says that the old parent is free only when nothing else holds it", () => {
    expect(freed(nodes, works(["b"]), "b", "a")).toBe(true);
    expect(freed(nodes, works(["b", "d"]), "b", "a")).toBe(false);
    expect(freed(nodes, works(["d"]), "b", "a")).toBe(false);
  });

  it("takes the card that is covered most, and none that is only touched", () => {
    const laid = layPicture([{ id: "a", parent: undefined }, { id: "b", parent: "a" }, { id: "c", parent: "a" }], { layout: "across", indent: 20, widthOf: () => 100, heightOf: () => 50 });
    const [b, c] = [laid.byId.get("b")!, laid.byId.get("c")!];
    const over = (part: number) => coveredBy(laid, "b", { x: c.x - b.x - 100 * (1 - part), y: 0 }, new Set(["b"]));
    expect([over(0.9), over(0.2)]).toEqual(["c", undefined]);
  });
});

describe("an issue that is open in the pane", () => {
  const entry = (more: object = {}) => ({ a: { ...issue("a"), form: F(1), ...more } });
  const forms = (own: object, more: object = {}) => ({ [F(9)]: { august_index: { owner: { form: F(8), name: "Mill Lead" }, issues: entry(more) } }, [F(1)]: { august: issue("a", own) } });
  const card = (all: Record<string, object>, opened: string[]) => queueTree({ forms: [F(9)], as: "owners" }, read(all), NOW, new Set(opened)).nodes.find((n) => n.id === "a")!;

  it("is drawn as its own form says, before the index follows", () => {
    const all = forms({ state: "CLAIMED", claim: { by: { person: "gluck" }, until: "2026-01-06T12:00:00Z" } });
    expect([card(all, []).state.word, card(all, ["a"]).state.word, card(all, ["a"]).who]).toEqual(["new", "claimed", "Gluck"]);
  });

  it("says that it is broken, names the fields and keeps what August last could read", () => {
    const all = forms({ state: "ODD" }, { broken: ["wrong_kind state", "missing_field comments.c1.by"] });
    expect(card(all, ["a"])).toMatchObject({ state: { word: "new" }, tags: [{ word: "broken", tone: "bad" }] });
    expect(["wrong_kind state", "missing_field comments.c1.by", "cycle", "new_rule x"].map(tellBroken)).toEqual([
      { field: "state", says: "is a value of the wrong kind" },
      { field: "comments.c1.by", says: "is missing" },
      { field: "", says: "waits for itself in a ring" },
      { field: "x", says: "breaks the rule: new rule" },
    ]);
  });
});
