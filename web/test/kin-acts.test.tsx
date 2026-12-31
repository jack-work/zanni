import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { applyRoot, inverse, type JsonObject } from "figaro-forms";
import { AriaClient } from "figaro-forms/aria";
import { readFileSync } from "node:fs";
import { createStore, Provider } from "jotai";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { bornIn, kinChange, putBack, removedIn, tears, wedIn, type KinAsk } from "../src/comedia/family-acts";
import { familyTree, faultsIn, holesIn, kinId } from "../src/comedia/family";
import { KinPanel, type LastKin } from "../src/comedia/kin-panel";
import { mock } from "./mock";

type Doc = { people: { id: string }[]; unions: { id: string; partners: string[]; children: string[] }[] };
const doc = JSON.parse(readFileSync("tree/fixture.json", "utf8")) as Doc;
const inOrder = (ids: string[]) => Object.fromEntries(ids.map((id, order) => [id, { order }]));
const bare = (v: unknown): unknown =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k, x]) => k !== "id" && x !== null).map(([k, x]) => [k, bare(x)])) : v;
const root = {
  people: Object.fromEntries(doc.people.map((p, order) => [p.id, { ...(bare(p) as object), order }])),
  unions: Object.fromEntries(doc.unions.map((u, order) => [u.id, { order, partners: inOrder(u.partners), children: inOrder(u.children) }])),
} as unknown as JsonObject;

const couple = doc.unions.find((u) => u.partners.length === 2 && u.children.length > 1)!;
const [head, wife] = couple.partners as [string, string];
const [first, second] = couple.children as [string, string];
let made = 0;
const makeId = (letter: string) => letter + "new" + ++made;
const done = (ask: KinAsk, from = root) => {
  const change = kinChange(from, ask, makeId);
  if ("why" in change) throw new Error(change.why);
  return { ...change, root: applyRoot(change.patch, from) };
};
const why = (ask: KinAsk, from = root) => {
  const change = kinChange(from, ask, makeId);
  return "why" in change ? change.why : "";
};

describe("a change of the family", () => {
  it("a child comes last among the children of the family it is added to", () => {
    const { root: now, person } = done({ act: "child", person: head, name: " Orla ", union: couple.id });
    expect(wedIn(now, head).find((u) => u.id === couple.id)?.children).toEqual([...couple.children, person]);
    expect((now.people as Record<string, { name: string }>)[person]?.name).toBe("Orla");
  });

  it("a partner stands beside the person in a family of their own", () => {
    const lone = doc.people.find((p) => wedIn(root, p.id).length === 0)!.id;
    const { root: now, person } = done({ act: "partner", person: lone, name: "Orla" });
    expect(wedIn(now, lone).map((u) => [...u.partners])).toEqual([[lone, person]]);
  });

  it("a second parent joins the first, and there are never three", () => {
    const one = done({ act: "parent", person: head, name: "Una" });
    const two = done({ act: "parent", person: head, name: "Bran" }, one.root);
    expect(bornIn(two.root, head)?.partners.length).toBe(2);
    expect(why({ act: "parent", person: head, name: "Third" }, two.root)).toMatch(/Both parents/);
  });

  it("every change can be taken back whole", () => {
    for (const ask of [
      { act: "child", person: head, name: "Orla", union: couple.id },
      { act: "partner", person: first, name: "Orla" },
      { act: "parent", person: head, name: "Orla" },
    ] as const) {
      const change = done(ask);
      expect(applyRoot(inverse(change.patch), change.root)).toEqual(root);
    }
  });

  const AT_ = "2026-12-30T12:00:00Z";
  const refused: [string, KinAsk, RegExp][] = [
    ["without a name", { act: "child", person: head, name: "  " }, /name first/],
    ["a couple that is one already", { act: "tie", person: head, other: wife }, /already/],
    ["somebody with himself", { act: "tie", person: head, other: head }, /somebody else/],
    ["a brother with a sister, unasked", { act: "tie", person: first, other: second }, /brothers or sisters/],
    ["a parent with a child", { act: "tie", person: head, other: first }, /descends/],
    ["a child with a parent", { act: "tie", person: second, other: head }, /descends/],
    ["somebody who is gone", { act: "tie", person: head, other: "nobody" }, /not in the tree/],
    ["a third parent for children who have two", { act: "partner", person: head, name: "Orla", union: couple.id }, /two parents/],
  ];
  it.each(refused)("is refused: %s", (_name, ask, said) => {
    expect(why(ask)).toMatch(said);
  });

  const day = (r: JsonObject, entry = removedIn(r)[0]!.id) => {
    const made = putBack(r, entry);
    if ("why" in made) throw new Error(made.why);
    return applyRoot(made.patch, r);
  };
  const plain = (r: JsonObject) => ({ people: r.people, unions: r.unions });
  const leaf = doc.people.find((p) => wedIn(root, p.id).length === 0 && bornIn(root, p.id))!.id;

  it("somebody removed is out of the tree and out of every family, and can be put back a day later", () => {
    const gone = done({ act: "remove", person: leaf }).root;
    expect(JSON.stringify([gone.people, gone.unions])).not.toContain(`"${leaf}"`);
    expect(removedIn(gone)).toHaveLength(1);
    expect(plain(day(gone))).toEqual(plain(root));
    expect(removedIn(day(gone))).toHaveLength(0);
  });

  it("what was changed in between stays when somebody is put back", () => {
    const gone = done({ act: "remove", person: leaf }).root;
    const more = done({ act: "child", person: head, name: "Orla", union: couple.id }, gone);
    const back = day(more.root);
    expect(back.people).toHaveProperty(more.person);
    expect(bornIn(back, leaf)?.id).toBe(bornIn(root, leaf)?.id);
  });

  it("somebody added by mistake can be removed, with what was written about him since", () => {
    const added = done({ act: "partner", person: leaf, name: "Orla" });
    const people = added.root.people as Record<string, JsonObject>;
    const later = { ...added.root, people: { ...people, [added.person]: { ...people[added.person]!, born: { place: "Saltmere" } } } } as JsonObject;
    const gone = done({ act: "remove", person: added.person }, later).root;
    expect(plain(gone)).toEqual(plain(root));
    expect(plain(day(gone))).toEqual(plain(later));
  });

  it("a couple is untied and tied again as it was", () => {
    const tied = done({ act: "tie", person: leaf, other: doc.people.map((p) => p.id).find((o) => why({ act: "tie", person: leaf, other: o }) === "")! }).root;
    const union = wedIn(tied, leaf)[0]!.id;
    const free = done({ act: "untie", person: leaf, union, leaver: leaf }, tied).root;
    expect(plain(free)).toEqual(plain(root));
    expect(plain(day(free))).toEqual(plain(tied));
  });

  it("nobody is removed or untied on whom others hang", () => {
    expect(why({ act: "remove", person: first })).toMatch(/Others hang/);
    expect(why({ act: "untie", person: head, union: couple.id, leaver: wife })).toMatch(/outside the tree/);
  });

  it("a couple untied is not said to be put back while the other one is gone", () => {
    const tied = done({ act: "partner", person: leaf, name: "Orla" });
    const other = done({ act: "partner", person: tied.person, name: "Finn" }, tied.root);
    const union = wedIn(other.root, tied.person).find((u) => u.partners.includes(other.person))!.id;
    const free = applyRoot({ object: { Update: { unions: { object: { Delete: { [union]: (other.root.unions as JsonObject)[union]! } } }, people: { object: { Delete: { [other.person]: (other.root.people as JsonObject)[other.person]! } } } } } }, other.root);
    const listed = { ...free, removed: { r: { at: AT_, who: tied.person, unions: { [union]: (other.root.unions as JsonObject)[union]! } } } } as JsonObject;
    const change = putBack(listed, "r");
    expect("why" in change && change.why).toMatch(/other one is not in the tree/);
  });

  it("a tie is not put back when one of the two is gone, nor a partner where another stands", () => {
    const one = done({ act: "parent", person: head, name: "Una" });
    const two = done({ act: "parent", person: head, name: "Bran" }, one.root);
    const less = done({ act: "remove", person: two.person }, two.root).root;
    const other = done({ act: "parent", person: head, name: "Cormac" }, less).root;
    const made = putBack(other, removedIn(other)[0]!.id);
    expect("why" in made && made.why).toMatch(/Somebody else/);
  });

  it("brother and sister are tied when he is sure", () => {
    expect(wedIn(done({ act: "tie", person: first, other: second, sure: true }).root, first).some((u) => u.partners.includes(second))).toBe(true);
  });

  const hollow = () => {
    const added = done({ act: "child", person: head, name: "Orla", union: couple.id });
    const theirs = done({ act: "child", person: added.person, name: "Finn" }, added.root);
    return { back: inverse(added.patch), orla: added.person, finn: theirs.person, root: theirs.root };
  };

  it("taking back is seen to tear the tree when others were added under it meanwhile", () => {
    const { back, root: now } = hollow();
    expect(tears(back, now)).toBe(true);
    expect(tears(inverse(done({ act: "child", person: head, name: "Una", union: couple.id }).patch), done({ act: "child", person: head, name: "Una", union: couple.id }).root)).toBe(false);
  });

  it("a tree with a hole is drawn all the same, the hole and the loose ones named, and is mended step by step", () => {
    const { back, orla, finn, root: now } = hollow();
    const torn = applyRoot(back, now);
    expect([...holesIn(torn)]).toEqual([orla]);
    const form = "@7e1a0000000000000000000000000006";
    const drawn = familyTree(form, torn);
    const fault = (id: string, from = drawn) => from.nodes.find((n) => n.id === kinId(form, id))?.tags?.[0]?.word;
    expect(drawn.nodes).toHaveLength(doc.people.length + 2);
    expect([fault(orla), fault(finn), fault(head)]).toEqual(["missing", "not tied to the tree", undefined]);
    expect(drawn.plan!(() => ({ width: 196, height: 70 })).at.size).toBe(drawn.nodes.length);

    const named = done({ act: "mend", person: orla, name: "Orla" }, torn).root;
    const whole = done({ act: "born", person: orla, other: head, union: couple.id }, named).root;
    expect(faultsIn(whole)).toBe(1);
    expect(bornIn(whole, orla)?.id).toBe(couple.id);
    expect(familyTree(form, whole).nodes.some((n) => n.tags)).toBe(false);
    expect(faultsIn(done({ act: "clear", person: orla }, torn).root)).toBeLessThan(faultsIn(torn));
  });

  it("the nameless who were removed are told apart by whose child or partner they were", () => {
    const nameless = doc.people.filter((p) => /^[\s?]*$/.test(String((p as { name?: string }).name ?? "")) && why({ act: "remove", person: p.id }) === "").map((p) => p.id);
    expect(nameless.length).toBeGreaterThan(1);
    const both = nameless.slice(0, 2).reduce<JsonObject>((r, person) => done({ act: "remove", person }, r).root, root);
    const list = removedIn(both);
    expect(list.map((r) => r.name)).toEqual(["Name not recorded", "Name not recorded"]);
    for (const r of list) expect(r.parents.length + r.partners.length).toBeGreaterThan(0);
  });

  it("a tree drawn after it is the new one, though its people are the same", () => {
    const form = "@7e1a0000000000000000000000000009";
    const lone = doc.people.filter((p) => wedIn(root, p.id).length === 0).map((p) => p.id);
    const pair = lone.flatMap((a) => lone.map((b) => [a, b] as const)).find(([a, b]) => a !== b && why({ act: "tie", person: a, other: b }) === "")!;
    const now = done({ act: "tie", person: pair[0], other: pair[1] }).root;
    const facts = (r: JsonObject) => familyTree(form, r).details.get(kinId(form, pair[0]))!(0).facts.map((f) => f.name);
    expect(now.people).toBe(root.people);
    expect(facts(root)).not.toContain("married to");
    expect(facts(now)).toContain("married to");
    expect(faultsIn(now)).toBe(1);
  });
});

const F = "@7e1a0000000000000000000000000001";

function pane(person: string, from: JsonObject = root) {
  const core = (mock as unknown as { create(o: object): any }).create({ step: 1, forms: { [F]: structuredClone(from) } });
  const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
  const seen: string[] = [];
  function Page() {
    const [last, setLast] = useState<LastKin>();
    return <KinPanel client={client} place={{ form: F, path: ["people", person] }} node={kinId(F, person)} items={familyTree(F, from).nodes} me="miller" last={last} onLast={setLast} onNode={(id) => seen.push(id)} />;
  }
  const view = render(
    <Provider store={createStore()}>
      <Page />
    </Provider>,
  );
  return { ...view, core, seen };
}
afterEach(cleanup);

describe("the pane of a person", () => {
  it("shows what is known and what is not, and writes one field at its own path", async () => {
    const { core, findByRole, container } = pane(first);
    fireEvent.click(await findByRole("button", { name: "Edit Family name" }));
    const rows = [...container.querySelectorAll("[data-field]")].map((r) => r.getAttribute("data-field")!.split(".").slice(2).join("."));
    expect(rows).toEqual(["name", "given", "family", "born", "born.date", "born.place", "died", "died.date", "died.place"]);
    expect(container.querySelector("select")).toBeNull();
    fireEvent.click(await findByRole("button", { name: "Cancel" }));
    const died = container.querySelector(`[data-field="people.${first}.died.place"] .zr-ff-value`) as HTMLElement;
    fireEvent.click(died);
    fireEvent.change(await findByRole("textbox", { name: "where" }), { target: { value: "Saltmere" } });
    fireEvent.keyDown(await findByRole("textbox", { name: "where" }), { key: "Enter" });
    await waitFor(() => expect(core.forms[F].people[first].died.place).toBe("Saltmere"), { timeout: 3000 });
  });

  it("adds a child, goes to it, and takes it back", async () => {
    const { core, seen, findByRole } = pane(head);
    fireEvent.click(await findByRole("button", { name: "Add a child" }));
    fireEvent.change(await findByRole("textbox", { name: "Name" }), { target: { value: "Orla" } });
    await act(async () => fireEvent.click(await findByRole("button", { name: "Add" })));
    const names = () => Object.values(core.forms[F].people as Record<string, { name?: string }>).map((p) => p.name);
    await waitFor(() => expect(names()).toContain("Orla"), { timeout: 3000 });
    await waitFor(() => expect(seen).toHaveLength(1));
    fireEvent.click(await findByRole("button", { name: "Take it back" }));
    await waitFor(() => expect(names()).not.toContain("Orla"), { timeout: 3000 });
    expect(core.forms[F]).toEqual(root);
  });
});

describe("what the pane says, it says where he looks", () => {
  const two = done({ act: "parent", person: head, name: "Una" });
  const both = done({ act: "parent", person: head, name: "Bran" }, two.root);
  const less = done({ act: "remove", person: both.person }, both.root).root;
  const taken = done({ act: "parent", person: head, name: "Cormac" }, less).root;

  it("a refused Put back is told in its own line of the list", async () => {
    const { findByRole, container } = pane(first, taken);
    fireEvent.click(await findByRole("button", { name: /^Put back Bran/ }));
    const said = await findByRole("alert");
    expect(said.textContent).toMatch(/Somebody else/);
    expect(said.closest("li")).toBe(container.querySelector(".com-kin-removed li"));
  });

  it("an empty place taken out is listed with whose parent it was", async () => {
    const added = done({ act: "child", person: head, name: "Orla", union: couple.id });
    const theirs = done({ act: "child", person: added.person, name: "Finn" }, added.root).root;
    const torn = applyRoot(inverse(added.patch), theirs);
    const clear = done({ act: "clear", person: added.person }, torn).root;
    const { findByRole } = pane(first, clear);
    await findByRole("button", { name: /no longer parent of Finn$/ });
  });

  it("a child with three parents is marked, and one of the three can be untied", async () => {
    const lone = done({ act: "remove", person: wife }).root;
    const mine = kinChange(lone, { act: "partner", person: head, name: "Una", union: couple.id }, makeId);
    const theirs = kinChange(lone, { act: "partner", person: head, name: "Bran", union: couple.id }, makeId);
    if ("why" in mine || "why" in theirs) throw new Error("refused");
    const crowd = applyRoot(theirs.patch, applyRoot(mine.patch, lone));
    const marked = familyTree(F, crowd).nodes.filter((n) => n.tags?.some((t) => /more than two parents/.test(t.word)));
    expect(marked).toHaveLength(3);
    const { findByRole } = pane(head, crowd);
    fireEvent.click(await findByRole("button", { name: "Untie" }));
    const choices = await findByRole("group", { name: "Which family" });
    expect(choices.textContent).toMatch(/Una leaves this family.*Bran leaves this family/);
    const free = done({ act: "untie", person: head, union: couple.id, leaver: mine.person }, crowd).root;
    expect(faultsIn(free)).toBeLessThan(faultsIn(crowd));
    expect(faultsIn(done({ act: "remove", person: mine.person }, crowd).root)).toBe(1);
  });
});

describe("the pane does not offer what is always refused", () => {
  it("Untie stands only where one of the two still belongs to the tree", async () => {
    const outside = pane(head);
    await outside.findByRole("button", { name: "Remove" });
    expect(outside.queryByRole("button", { name: "Untie" })).toBeNull();
    cleanup();
    const lone = doc.people.map((p) => p.id).filter((p) => wedIn(root, p).length === 0 && bornIn(root, p));
    const pair = lone.flatMap((a) => lone.map((b) => [a, b] as const)).find(([a, b]) => a !== b && why({ act: "tie", person: a, other: b }) === "")!;
    const inside = pane(pair[0], done({ act: "tie", person: pair[0], other: pair[1] }).root);
    fireEvent.click(await inside.findByRole("button", { name: "Untie" }));
    expect((await inside.findByRole("group", { name: "Which family" })).textContent).toMatch(/^from /);
  });
});

it("a copy is only read: its people have no fields to edit", () => {
  const form = "@7e1a0000000000000000000000000008";
  const copy = familyTree(form, { ...structuredClone(root), copied: { at: "2026-12-29T12:00:00Z", commit: "sample" } });
  expect(copy.spots?.size).toBe(0);
  expect(copy.details.get(kinId(form, head))!(0).facts.at(-1)?.name).toBe("copied");
});
