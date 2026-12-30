import { applyRoot, type JsonObject } from "figaro-forms";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { same, toForm, toTree } from "../../bin/family-form.mjs";
import { kinChange, putBack, removedIn, type KinAsk, type KinChange } from "../src/comedia/family-acts";
import { bitsIn, dropBit, linkSource, saveBit } from "../src/comedia/family-bits";
import { familyTree } from "../src/comedia/family";

const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const full = read("test/fixtures/family-full.json");
let made = 0;
const makeId = (letter: string) => letter + "new" + ++made;
const AT = "2026-12-30T12:00:00Z";
type Step = (form: JsonObject) => KinChange;
const after = (steps: readonly Step[]) =>
  steps.reduce<JsonObject>((form, step) => {
    const change = step(form);
    if ("why" in change) throw new Error(change.why);
    return applyRoot(change.patch, form);
  }, toForm(full));
const kin = (ask: KinAsk): Step => (form) => kinChange(form, ask, makeId, AT);
const back = (steps: readonly Step[], base: unknown = undefined) => toTree(after(steps), { ...(base !== undefined && { base }), ref: "@7e1a", at: "2026-12-30" });
const person = (doc: { people: readonly Record<string, unknown>[] }, id: string) => doc.people.find((p) => p.id === id);

describe("a family tree as a form and back", () => {
  it.each(["test/fixtures/family-full.json", "tree/fixture.json"])("%s comes back the same, in the same order, but for what is empty", (path) => {
    const doc = read(path);
    const { doc: again, dropped } = toTree(JSON.parse(JSON.stringify(toForm(doc))));
    expect(same(again, doc)).toBe(true);
    expect(dropped).toBe(0);
    expect(again.people.map((p) => p.id)).toEqual(doc.people.map((p: { id: string }) => p.id));
  });

  it("the check can fail: a lost note, a changed order and a lost place are seen", () => {
    const lost = structuredClone(full);
    lost.people[0].notes.pop();
    const turned = structuredClone(full);
    turned.unions[0].partners.reverse();
    const bare = structuredClone(full);
    delete bare.people[0].born.place;
    for (const other of [lost, turned, bare]) expect(same(other, full)).toBe(false);
  });

  it("the form keeps no empty value and no list, but for a rare nothing", () => {
    const walk = (v: unknown): boolean => (Array.isArray(v) || v === null || v === "" ? false : typeof v !== "object" || Object.values(v as object).every(walk));
    expect(walk(toForm(full))).toBe(true);
  });

  it("a field nobody knows stops it, rather than being lost", () => {
    const strange = structuredClone(full);
    strange.people[0].hat = "straw";
    expect(() => toForm(strange)).toThrow(/does not hold: hat/);
  });

  it("the pane reads it: spellings, notes and sources, also the older note of one string", () => {
    const form = toForm(full);
    expect(bitsIn(form, "orrin", "aka").map((b) => b.words.name)).toEqual(["Odhrán", "Orrin the Miller"]);
    expect(bitsIn(form, "tamsin", "notes").map((b) => b.words.text)).toEqual(["One line,\nand another."]);
    expect(bitsIn(form, "orrin", "sources").map((b) => b.others)).toEqual([0, 0]);
    expect(familyTree("@7e1a0000000000000000000000000003", form).nodes).toHaveLength(5);
  });

  const undone: [string, Step[]][] = [
    ["a child added and removed", [kin({ act: "child", person: "pell", name: "Orla", union: "u2" }), (f) => kinChange(f, { act: "remove", person: Object.keys(f.people as object).find((p) => p.startsWith("pnew"))! }, makeId, AT)]],
    ["somebody removed and put back", [kin({ act: "remove", person: "corwen" }), (f) => putBack(f, removedIn(f)[0]!.id)]],
    ["a source dropped and put back", [(f) => dropBit(f, "orrin", "sources", "s1", makeId, AT), (f) => putBack(f, removedIn(f)[0]!.id)]],
    ["a note dropped and put back", [(f) => dropBit(f, "tamsin", "notes", "n0", makeId, AT), (f) => putBack(f, removedIn(f)[0]!.id)]],
  ];
  it.each(undone)("%s: the export is the tree as it was", (_name, steps) => {
    expect(same(back(steps).doc, full)).toBe(true);
  });

  it("what was changed in the pane comes out, and against the old tree it names the form as its source", () => {
    const { doc, changes } = back(
      [
        kin({ act: "child", person: "pell", name: "Orla Ashgrove", union: "u2" }),
        (f) => saveBit(f, { person: "tamsin", kind: "notes", words: { text: "A new one." }, me: "miller" }, makeId, AT),
        (f) => saveBit(f, { person: "pell", kind: "aka", words: { name: "Peadar", source: "roll" }, me: "miller" }, makeId, AT),
        (f) => linkSource(f, "corwen", "s2"),
      ],
      full,
    );
    expect(changes).toBe(3);
    expect(doc.sources.at(-1)).toEqual({ id: "family-form", kind: "family form", ref: "@7e1a", date: "2026-12-30" });
    expect(person(doc, "tamsin")?.notes).toEqual([
      { text: "One line,\nand another.", cites: ["family-form"] },
      { text: "A new one.", by: "miller", date: "2026-12-30", cites: ["family-form"] },
    ]);
    expect(person(doc, "pell")?.cites).toEqual({ aka: ["family-form"] });
    expect(doc.unions[1]).toMatchObject({ children: ["corwen", expect.stringMatching(/^pnew/)], cites: { children: ["family-form"] } });
    expect(person(doc, "corwen")).toMatchObject({ sources: ["s2"] });
    expect(person(doc, "orrin")).toEqual(person(toTree(toForm(full)).doc, "orrin"));
  });

  it("without a change nothing is cited and no source is added", () => {
    const { doc, changes } = back([], full);
    expect([changes, same(doc, full)]).toEqual([0, true]);
  });

  it("somebody removed leaves no name behind, in no family and no collection", () => {
    const { doc, dropped } = back([kin({ act: "remove", person: "corwen" })]);
    expect(JSON.stringify(doc)).not.toMatch(/corwen/i);
    expect(dropped).toBe(1);
  });
});
