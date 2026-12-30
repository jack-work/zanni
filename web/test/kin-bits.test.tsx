import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { applyRoot, type JsonObject } from "figaro-forms";
import { AriaClient } from "figaro-forms/aria";
import { createStore, Provider } from "jotai";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { putBack, removedIn, type KinChange } from "../src/comedia/family-acts";
import { bitsIn, dropBit, freeSources, linkSource, saveBit, type BitKind, type Given } from "../src/comedia/family-bits";
import { familyTree, kinId } from "../src/comedia/family";
import { KinPanel, type LastKin } from "../src/comedia/kin-panel";
import { mock } from "./mock";

const root: JsonObject = {
  people: {
    orrin: { name: "Orrin Ashgrove", order: 0, aka: [{ name: "Orrie", source: "letters" }], notes: "Kept the mill.", sources: ["s1"], cites: { "born.date": { s1: true } } },
    tamsin: { name: "Tamsin Wexley", order: 1, sources: { s1: true } },
    pell: { name: "Pell Ashgrove", order: 2 },
  },
  unions: { u1: { order: 0, partners: { orrin: { order: 0 }, tamsin: { order: 1 } }, children: { pell: { order: 0 } } } },
  sources: { s1: { kind: "parish book", ref: "Saltmere 12", order: 0 }, s2: { kind: "school roll", order: 1 } },
};
let made = 0;
const makeId = (letter: string) => letter + "new" + ++made;
const AT = "2026-12-30T12:00:00Z";
const ok = (change: KinChange, from: JsonObject) => {
  if ("why" in change) throw new Error(change.why);
  return applyRoot(change.patch, from);
};
const save = (given: Partial<Given> & Pick<Given, "kind" | "words">, from = root) => saveBit(from, { person: "orrin", me: "miller", ...given }, makeId, AT);
const why = (change: KinChange) => ("why" in change ? change.why : "");
const said = (r: JsonObject, kind: BitKind, person = "orrin") => bitsIn(r, person, kind).map((b) => Object.values(b.words).filter(Boolean).join(" | "));

describe("spellings, notes and sources of a person", () => {
  it("are read in the older way of writing too, and a new one keeps the old ones", () => {
    expect([said(root, "aka"), said(root, "notes"), said(root, "sources")]).toEqual([["Orrie | letters"], ["Kept the mill."], ["parish book | Saltmere 12"]]);
    const now = ok(save({ kind: "aka", words: { name: "Odhrán", source: "census" } }), root);
    expect(said(now, "aka")).toEqual(["Orrie | letters", "Odhrán | census"]);
    const noted = ok(save({ kind: "notes", words: { text: "Sold it." } }), now);
    expect(said(noted, "notes")).toEqual(["Kept the mill.", "Sold it."]);
    expect(bitsIn(noted, "orrin", "notes")[1]).toMatchObject({ by: "miller", date: "2026-12-30" });
    expect(familyTree("@7e1a0000000000000000000000000007", noted).nodes.find((n) => n.title === "Orrin Ashgrove")?.names).toContain("Odhrán");
  });

  it("a source is one for all who name it: changed here, changed there; removed here, it stays there", () => {
    const [first] = bitsIn(root, "orrin", "sources");
    expect(first?.others).toBe(1);
    const now = ok(save({ kind: "sources", id: "s1", words: { kind: "parish book", ref: "", note: "page torn" } }), root);
    expect(said(now, "sources", "tamsin")).toEqual(["parish book | page torn"]);
    const less = ok(dropBit(now, "orrin", "sources", "s1", makeId, AT), now);
    expect([said(less, "sources"), said(less, "sources", "tamsin")]).toEqual([[], ["parish book | page torn"]]);
    expect(less.people).toMatchObject({ orrin: { cites: { "born.date": {} } } });
    const back = ok(putBack(less, removedIn(less)[0]!.id), less);
    expect(back.people).toMatchObject({ orrin: { sources: { s1: true }, cites: { "born.date": { s1: true } } } });
  });

  it("a source of the tree can be named by another person, and then is no longer offered", () => {
    expect(freeSources(root, "orrin").map((s) => s.id)).toEqual(["s2"]);
    const now = ok(linkSource(root, "orrin", "s2"), root);
    expect([freeSources(now, "orrin"), said(now, "sources")]).toEqual([[], ["parish book | Saltmere 12", "school roll"]]);
  });

  const kinds: [BitKind, string][] = [["aka", "a0"], ["notes", "n0"]];
  it.each(kinds)("%s: what was removed can be put back a day later", (kind, id) => {
    const less = ok(dropBit(root, "orrin", kind, id, makeId, AT), root);
    expect(said(less, kind)).toEqual([]);
    expect(removedIn(less)[0]?.what).toMatch(/^a (spelling|note) \(/);
    expect(said(ok(putBack(less, removedIn(less)[0]!.id), less), kind)).toEqual(said(root, kind));
  });

  const refused: [string, KinChange, RegExp][] = [
    ["a spelling without a place", save({ kind: "aka", words: { name: "Odhrán", source: " " } }), /Fill in: Where it stands/],
    ["the name itself", save({ kind: "aka", words: { name: "Orrin Ashgrove", source: "x" } }), /name itself/],
    ["a spelling twice", save({ kind: "aka", words: { name: "Orrie", source: "x" } }), /listed already/],
    ["a spelling as long as a letter", save({ kind: "aka", words: { name: "O".repeat(81), source: "x" } }), /too long/],
    ["an empty note", save({ kind: "notes", words: { text: "\n" } }), /Fill in/],
    ["a note that is gone", save({ kind: "notes", id: "n9", words: { text: "x" } }), /removed meanwhile/],
  ];
  it.each(refused)("is refused: %s", (_name, change, words) => {
    expect(why(change)).toMatch(words);
  });
});

const F = "@7e1a0000000000000000000000000001";
function pane() {
  const core = (mock as unknown as { create(o: object): any }).create({ step: 1, forms: { [F]: structuredClone(root) } });
  const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
  function Page({ there }: { there: boolean }) {
    const [last, setLast] = useState<LastKin>();
    return there && <KinPanel client={client} place={{ form: F, path: ["people", "orrin"] }} node={kinId(F, "orrin")} items={familyTree(F, root).nodes} me="miller" last={last} onLast={setLast} onNode={() => {}} />;
  }
  const store = createStore();
  const page = (there: boolean) => (
    <Provider store={store}>
      <Page there={there} />
    </Provider>
  );
  const view = render(page(true));
  return { ...view, core, leave: () => view.rerender(page(false)), again: () => view.rerender(page(true)) };
}
afterEach(cleanup);

describe("the lists of the pane", () => {
  it("a long note begun and left is there again, and is saved once", async () => {
    const { core, findByRole, leave, again } = pane();
    fireEvent.click(await findByRole("button", { name: "Add a note" }));
    fireEvent.change(await findByRole("textbox", { name: "Note" }), { target: { value: "Two lines\nof it" } });
    leave();
    again();
    const field = (await findByRole("textbox", { name: "Note" })) as HTMLTextAreaElement;
    expect(field.value).toBe("Two lines\nof it");
    await act(async () => fireEvent.click(await findByRole("button", { name: "Save" })));
    await waitFor(() => expect(said(core.forms[F], "notes")).toEqual(["Kept the mill.", "Two lines\nof it"]), { timeout: 3000 });
    expect(core.sets).toHaveLength(1);
  });

  it("a note removed and put back stands there to be read, not opened to be changed", async () => {
    const { findByRole, findByText, queryByRole, queryByText } = pane();
    fireEvent.click(await findByText("Kept the mill."));
    fireEvent.click((await findByRole("form", { name: "Change a note" })).querySelector(".zr-ff-pair")!.lastElementChild!);
    await waitFor(() => expect(queryByText("Kept the mill.")).toBeNull(), { timeout: 3000 });
    fireEvent.click(await findByRole("button", { name: "Take it back" }));
    await findByText("Kept the mill.");
    expect(queryByRole("textbox", { name: "Note" })).toBeNull();
  });

  it("Esc does not throw a begun note away without a word", async () => {
    const { findByRole, queryByRole } = pane();
    fireEvent.click(await findByRole("button", { name: "Add a note" }));
    const field = () => queryByRole("textbox", { name: "Note" }) as HTMLTextAreaElement | null;
    fireEvent.change(field()!, { target: { value: "Half a" } });
    fireEvent.keyDown(field()!, { key: "Escape" });
    expect([field()?.value, (await findByRole("alert")).textContent]).toEqual(["Half a", expect.stringMatching(/not saved.*once more/)]);
    fireEvent.change(field()!, { target: { value: "Half a note" } });
    fireEvent.keyDown(field()!, { key: "Escape" });
    expect(field()?.value).toBe("Half a note");
    fireEvent.keyDown(field()!, { key: "Escape" });
    expect(field()).toBeNull();
  });

  it("a note changed by another meanwhile is not written over unseen", async () => {
    const { core, findByRole, findByText } = pane();
    fireEvent.click(await findByText("Kept the mill."));
    fireEvent.change(await findByRole("textbox", { name: "Note" }), { target: { value: "Mine" } });
    act(() => core.setForm(F, { ...structuredClone(root), people: { ...(root.people as JsonObject), orrin: { ...((root.people as JsonObject).orrin as JsonObject), notes: "Theirs" } } }));
    await new Promise((r) => setTimeout(r, 100));
    fireEvent.click(await findByRole("button", { name: "Save" }));
    await findByText(/It is now: Theirs/);
    expect(core.sets ?? []).toHaveLength(0);
    await act(async () => fireEvent.click(await findByRole("button", { name: "Save" })));
    await waitFor(() => expect(said(core.forms[F], "notes")).toEqual(["Mine"]), { timeout: 3000 });
  });
});
