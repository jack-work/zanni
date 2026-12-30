import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { AriaClient } from "figaro-forms/aria";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import { isSecretKey, readDraft } from "../../packages/react/src/jotai/lib/form-edit";
import { FormFields } from "../../packages/react/src/jotai/components/form-fields";
import { unsavedOf } from "../../packages/react/src/jotai/lib/unsaved";
import { issueAt, ruleFor } from "../src/comedia/fields";
import { mock } from "./mock";

const F = "@7e1a0000000000000000000000000001";

const show = (root: object, extra: object = {}) => pane(root, extra).core;

function pane(root: object, extra: object = {}) {
  const core = (mock as unknown as { create(o: object): any }).create({ step: 1, forms: { [F]: root }, ...extra });
  const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
  const retain = client.forms.retain.bind(client.forms);
  client.forms.retain = (ref) => {
    const replica = retain(ref);
    const set = replica.set.bind(replica);
    replica.set = async (path, next) => {
      if (!core.meanwhile) return set(path, next);
      core.setForm(F, core.meanwhile);
      await new Promise((done) => setTimeout(done, 50));
      return { ok: false, refusal: { key: "title", kind: "conflict", reason: "changed meanwhile" } };
    };
    return replica;
  };
  const store = createStore();
  const page = (there: boolean) => (
    <Provider store={store}>
      <h2>Outside</h2>
      {there && <FormFields client={client} form={F} title="Fields" origin="card" rule={ruleFor} />}
    </Provider>
  );
  const { rerender } = render(page(true));
  return { core, client, leave: () => rerender(page(false)), again: () => rerender(page(true)) };
}
const row = (name: string) => [...document.querySelectorAll<HTMLElement>(".zr-ff-row")].find((r) => r.querySelector(".zr-ff-name")!.textContent!.replace(/\d+$/, "") === name)!;
const value = (name: string) => row(name).querySelector<HTMLElement>(".zr-ff-value")!;
const field = (name: string) => row(name).querySelector("textarea")!;
const button = (name: string, words: string) => [...row(name).querySelectorAll("button")].find((b) => b.textContent === words)!;
const open = async (name: string, draft: string) => {
  await waitFor(() => expect(row(name)).toBeTruthy(), { timeout: 3000 });
  fireEvent.click(value(name));
  fireEvent.change(field(name), { target: { value: draft } });
};
const writes = (core: { calls: { method: string }[] }) => core.calls.filter((c) => c.method === "figaro.set");

afterEach(cleanup);

describe("a field of a form", () => {
  it("is written once, on Enter or on leaving it, and keeps its kind", async () => {
    const core = show({ title: "Old", count: 7, code: "123" });
    await open("title", "New");
    fireEvent.change(field("title"), { target: { value: "Newer" } });
    expect(writes(core)).toHaveLength(0);
    fireEvent.keyDown(field("title"), { key: "Enter" });
    expect(value("title").textContent).toBe("Newer");
    await waitFor(() => expect(writes(core)).toHaveLength(1));
    await open("count", "8");
    fireEvent.click(document.querySelector("h2")!);
    await open("code", "1234");
    fireEvent.click(document.querySelector("h2")!);
    await waitFor(() => expect(core.forms[F]).toEqual({ title: "Newer", count: 8, code: "1234" }));
    expect(writes(core)).toHaveLength(3);
  });

  it("gives way to the next field at the first tap, and is written", async () => {
    const core = show({ title: "Old", count: 7 });
    await open("title", "New");
    const next = value("count");
    fireEvent.pointerDown(next);
    fireEvent.focusOut(field("title"), { relatedTarget: null });
    expect(field("title"), "the page does not move under the finger").toBeTruthy();
    fireEvent.pointerUp(next);
    fireEvent.click(next);
    expect(field("count")).toBeTruthy();
    await waitFor(() => expect(core.forms[F]).toEqual({ title: "New", count: 7 }));
    expect(writes(core)).toHaveLength(1);
  });

  it("is not written when it is taken back, unchanged or not of its kind", async () => {
    const core = show({ title: "Old", count: 7 });
    await open("title", "New");
    fireEvent.keyDown(field("title"), { key: "Escape" });
    await open("title", "Old");
    fireEvent.click(document.querySelector("h2")!);
    await open("count", "seven");
    fireEvent.click(document.querySelector("h2")!);
    expect(row("count").textContent).toContain("not a number");
    expect(writes(core)).toHaveLength(0);
  });

  it("goes back when it is refused, says why and keeps the words", async () => {
    show({ title: "Old" }, { writable: [] });
    await open("title", "New");
    fireEvent.keyDown(field("title"), { key: "Enter" });
    await waitFor(() => expect(row("title").textContent).toContain("denied to this principal"), { timeout: 3000 });
    expect(value("title").textContent).toBe("Old");
    fireEvent.click([...row("title").querySelectorAll("button")].find((b) => b.textContent === "Try again")!);
    expect(field("title").value).toBe("New");
  });

  it("is never written over what somebody else wrote meanwhile, until he says so", async () => {
    const core = show({ title: "Old" });
    await open("title", "Mine");
    act(() => core.setForm(F, { title: "Theirs" }));
    await waitFor(() => expect(row("title").textContent).toContain("Somebody changed this meanwhile"), { timeout: 3000 });
    fireEvent.click(document.querySelector("h2")!);
    expect(field("title").value).toBe("Mine");
    expect(writes(core)).toHaveLength(0);
    fireEvent.click([...row("title").querySelectorAll("button")].find((b) => b.textContent === "Keep mine")!);
    await waitFor(() => expect(core.forms[F]).toEqual({ title: "Mine" }));
  });

  it("offers mine or theirs when the daemon finds the conflict, and keeps the words", async () => {
    const core = show({ title: "Old" });
    await open("title", "Mine");
    core.meanwhile = { title: "Theirs" };
    fireEvent.keyDown(field("title"), { key: "Enter" });
    await waitFor(() => expect(row("title").textContent).toContain("Somebody changed this meanwhile"), { timeout: 3000 });
    expect([field("title").value, row("title").querySelector(".zr-ff-now")!.textContent]).toEqual(["Mine", "Theirs"]);
    fireEvent.click(button("title", "Take theirs"));
    expect(value("title").textContent).toBe("Theirs");
    expect(row("title").querySelector(".zr-ff-refused")).toBeNull();
  });

  it("keeps the words of an edit that is refused after the pane was left, and those that could not be sent", async () => {
    const { core, client, leave, again } = pane({ title: "Old", place: { street: { number: 12 } } }, { writable: [] });
    await open("title", "New");
    leave();
    await waitFor(() => expect(unsavedOf(client).all().map((u) => [u.path.join("."), u.draft, u.origin])).toEqual([["title", "New", "card"]]), { timeout: 3000 });
    again();
    await waitFor(() => expect(row("title").textContent).toContain("You wrote: New"), { timeout: 3000 });
    fireEvent.click(button("title", "Let it be"));
    fireEvent.click(row("street").querySelector(".zr-ff-name")!);
    await open("number", "12b");
    leave();
    expect(writes(core)).toHaveLength(1);
    again();
    await waitFor(() => expect(row("number").textContent).toContain("You wrote: 12b"), { timeout: 3000 });
  });

  it("keeps the words of a new field too, and adds it on Enter", async () => {
    const { core, client, leave, again } = pane({ title: "Old" });
    await waitFor(() => expect(row("title")).toBeTruthy(), { timeout: 3000 });
    const box = () => document.querySelector("form")!;
    fireEvent.click(document.querySelector(".zr-ff-add")!);
    fireEvent.change(box().querySelector("input")!, { target: { value: "town" } });
    fireEvent.change(box().querySelector("textarea")!, { target: { value: "Seville" } });
    leave();
    expect(unsavedOf(client).all().map((u) => u.path.at(-1))).toEqual(["a new field"]);
    again();
    await waitFor(() => expect(box().querySelector("textarea")!.value).toBe("Seville"), { timeout: 3000 });
    expect(unsavedOf(client).all()).toEqual([]);
    fireEvent.keyDown(box().querySelector("textarea")!, { key: "Enter" });
    await waitFor(() => expect(core.forms[F]).toEqual({ title: "Old", town: "Seville" }));
  });

  it("says that it was not removed when removing is refused", async () => {
    show({ title: "Old" }, { writable: [] });
    await waitFor(() => expect(row("title")).toBeTruthy(), { timeout: 3000 });
    fireEvent.click(value("title"));
    fireEvent.click(button("title", "Remove"));
    fireEvent.click(button("title", "Remove it, yes"));
    await waitFor(() => expect(row("title").textContent).toContain("This field was not removed."), { timeout: 3000 });
    expect(row("title").textContent).not.toContain("You wrote");
  });

  it("is added beside the others, never twice and never by a path in its name", async () => {
    const core = show({ title: "Old", place: { town: "Seville" } });
    await waitFor(() => expect(row("title")).toBeTruthy(), { timeout: 3000 });
    const adders = [...document.querySelectorAll<HTMLElement>(".zr-ff-add")];
    fireEvent.click(adders[0]!);
    const form = document.querySelector("form")!;
    const name = form.querySelector("input")!;
    const add = (n: string, v: string) => {
      fireEvent.change(name, { target: { value: n } });
      fireEvent.change(form.querySelector("textarea")!, { target: { value: v } });
      fireEvent.submit(form);
    };
    for (const bad of ["town", "a.b", "list[0]", " "]) add(bad, "x");
    expect(writes(core)).toHaveLength(0);
    add("street", "Sierpes");
    await waitFor(() => expect(core.forms[F]).toEqual({ title: "Old", place: { town: "Seville", street: "Sierpes" } }));
  });

  it("is removed with a second tap and can be put back", async () => {
    const core = show({ title: "Old", count: 7 });
    await waitFor(() => expect(row("count")).toBeTruthy(), { timeout: 3000 });
    fireEvent.click(value("count"));
    fireEvent.click(button("count", "Remove"));
    expect(writes(core)).toHaveLength(0);
    fireEvent.click(button("count", "Remove it, yes"));
    await waitFor(() => expect(core.forms[F]).toEqual({ title: "Old" }));
    fireEvent.click([...document.querySelectorAll("button")].find((b) => b.textContent === "Put it back")!);
    await waitFor(() => expect(core.forms[F]).toEqual({ title: "Old", count: 7 }));
  });

  it("does not show a secret before he asks for it", async () => {
    show({ "api-token": "shh", passwd: "shh", list: [{ authorization: "shh" }], tokens: { mill: "shh" } });
    await waitFor(() => expect(row("api-token")).toBeTruthy(), { timeout: 3000 });
    expect(document.body.textContent).not.toContain("shh");
    expect(["authKey", "password", "API_TOKEN", "authorization", "monkey", "keyboard", "title"].map(isSecretKey)).toEqual([true, true, true, true, false, false, false]);
  });
});

describe("the fields of an issue", () => {
  it("leaves what belongs to an action to that action, also inside an inline item", () => {
    expect(ruleFor(["august", "state"])?.shut).toBeTruthy();
    expect(ruleFor(["august", "children", "a", "item", "claim"])?.shut).toBeTruthy();
    expect(ruleFor(["august", "children"])?.parts).toBe(true);
    expect(ruleFor(["august", "id"])?.note).toBeTruthy();
    expect([["name"], ["system", "model"], ["target-aria"]].every((p) => ruleFor(p)?.shut)).toBe(true);
    expect([ruleFor(["august", "title"]), ruleFor(["state"])]).toEqual([{ closed: true }, undefined]);
  });

  it("are its own part of the form when it lies inside another issue", () => {
    const root = { august: { id: "a", children: { b: { item: { id: "b" } }, c: { form: F } } } };
    expect([issueAt("a")(root), issueAt("b")(root), issueAt("c")(root)]).toEqual([[], ["august", "children", "b", "item"], []]);
  });
});

it("reads a number only when it is kept exactly", () => {
  expect([readDraft("number", "0.5"), readDraft("json", "[1]")]).toEqual([{ ok: true, value: 0.5 }, { ok: true, value: [1] }]);
  for (const [kind, draft] of [["number", ""], ["number", "0x10"], ["number", "12345678901234567890"], ["json", "3"], ["json", "{"]] as const) expect(readDraft(kind, draft).ok).toBe(false);
});
