import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AriaClient, type TreeState } from "figaro-forms/aria";
import { App } from "../src/order/app";
import { answerUrlAtom, orderClientAtom } from "../src/order/state";
import type { FormRead } from "../src/order/drawn";
import { augustTree } from "../src/order/august";
import { FormsSource, type Forms } from "../src/order/tree-forms";
import { mock } from "./mock";

const A = "@7e1a0000000000000000000000000001";
const B = "@7e1a0000000000000000000000000002";
const issue = (id: string, more: object = {}) => ({ id, type: "WORK", title: "Piece " + id, state: "NEW", priority: "NEXT", ...more });
const rows = () => [...document.querySelectorAll<HTMLElement>(".zr-tree-row")];
const ids = () => rows().map((r) => r.dataset.id);

function mount(hash: string, forms: Record<string, unknown>, denied: Record<string, string> = {}, roles: object[] = [], answer = "") {
  window.history.replaceState(null, "", "/" + hash);
  const core = (mock as unknown as { create(o: object): any }).create({ step: 1, forms, denied, roles });
  const store = createStore();
  store.set(answerUrlAtom, answer);
  store.set(orderClientAtom, new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 }));
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
  return core;
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

describe("a live tree", () => {
  it("keeps place and selection when an inline child moves to its own form", async () => {
    const children = { b: { item: issue("b", { title: "Dig" }) }, c: { item: issue("c") } };
    const core = mount("#/tree/august/" + encodeURIComponent(A) + "/b", { [A]: { august: issue("a", { children }) } });
    await waitFor(() => expect(ids()).toEqual(["a", "b", "c"]), { timeout: 3000 });
    const seen: string[][] = [];
    const watch = new MutationObserver(() => seen.push(rows().map((r) => r.dataset.id + ":" + r.textContent)));
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    act(() => {
      core.setForm(B, { august: issue("b", { title: "Dig", state: "CLOSED", close: { result: "DONE" } }) });
      core.setForm(A, { august: issue("a", { children: { ...children, b: { form: B } } }) });
    });
    await waitFor(() => expect(rows()[1]!.textContent).toContain("done"), { timeout: 3000 });
    watch.disconnect();
    expect(ids()).toEqual(["a", "b", "c"]);
    expect(rows()[1]!.dataset.picked).toBe("");
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.filter((s) => s.length !== 3 || !s[1]!.startsWith("b:Dig"))).toEqual([]);
  });

  it("says that a tree is closed to the reader", async () => {
    mount("#/tree/august/" + encodeURIComponent(A), {}, { [A]: "the role may not read this form" });
    await waitFor(() => expect(document.querySelector(".zr-tv")!.getAttribute("data-standing")).toBe("refused"), { timeout: 3000 });
  });
});

describe("the page the order site opens on", () => {
  const ROLE = "@7e1a00000000000000000000000000a1";
  const entry = { form: B, title: "Dig", type: "WORK", state: "NEW", priority: "NEXT", asked_at: "2026-01-05T08:00:00Z" };
  const forms = { [A]: { august_index: { spec: 1, owner: { name: "Mill Lead" }, issues: { b: entry } } } };
  const roles = [{ id: A, name: "august index Mill Lead", target: "", form: forms[A] }, { id: ROLE, name: "Mill Lead", target: "", form: { "august-index": A } }];

  it.each(["#/tree/queue", "#/issues", "#/issues/x"])("shows every queue at %j", async (hash) => {
    const core = mount(hash, {}, {}, roles);
    await waitFor(() => expect(ids()).toEqual(["queue:" + A, "b"]), { timeout: 3000 });
    expect(document.querySelector(".zr-tv")!.getAttribute("data-standing")).toBe("live");
    expect(document.querySelector(".ord-nav[aria-current]")!.textContent).toBe("Trees");
    expect(core.calls.some((c: { params: { figaro_id?: string } }) => c.params?.figaro_id === ROLE)).toBe(false);
  });
});

describe("the roles, a source that knows nothing of August", () => {
  const form = (n: number) => "@7e1a" + String(n).padStart(28, "0");
  const seat = (n: number, name: string, up?: number, target = "gone" + n) => ({ id: form(n), name, target, form: { "role-name": name, chartered: { root: form(1).slice(0, 9), ...(up && { "reports-to": form(up) }), seat: "lead" } } });

  it("hangs each seat under the one it reports to, whoever holds it", async () => {
    mount("#/tree/roles", {}, {}, [seat(1, "Miller"), seat(2, "Mill Lead", 1), seat(3, "Stone Lead", 2), { id: form(4), name: "no seat", target: "", form: {} }]);
    await waitFor(() => expect(ids()).toEqual([form(1), form(2), form(3)]), { timeout: 3000 });
    expect(rows().map((r) => r.getAttribute("aria-level"))).toEqual(["1", "2", "3"]);
    expect(rows()[1]!.textContent).toContain("held");
  });
});

describe("answering a question", () => {
  const ask = (more: object = {}) => ({ [A]: { august: issue("q", { type: "QUESTION", title: "Keep or sell?", answerer: "miller", ...more }) } });
  const at = "#/tree/august/" + encodeURIComponent(A) + "/q";
  const form = () => document.querySelector<HTMLElement>(".zr-act");
  const button = (name: string | RegExp) => within(form()!).getByRole("button", { name });
  const reply = (status: number, body: unknown) => vi.fn<typeof fetch>(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));

  afterEach(() => vi.unstubAllGlobals());

  it("is not offered where the host names no address for it", async () => {
    mount(at, ask({ options: ["keep", "sell"] }));
    await waitFor(() => expect(document.querySelector(".zr-td-title")).toBeTruthy(), { timeout: 3000 });
    expect(form()).toBeNull();
  });

  it("chooses with one tap, sends with a second, and shows the reply as text", async () => {
    const send = reply(200, { said: "Written: <b>keep</b>." });
    vi.stubGlobal("fetch", send);
    mount(at, ask({ options: ["keep", "sell"] }), {}, [], "answer");
    await waitFor(() => expect(form()).toBeTruthy(), { timeout: 3000 });
    fireEvent.click(button("keep"));
    expect(send).not.toHaveBeenCalled();
    const go = button("Answer: keep");
    fireEvent.click(go);
    fireEvent.click(go);
    await waitFor(() => expect(form()!.textContent).toContain("Written: <b>keep</b>."));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toBe("answer");
    expect(JSON.parse(String(send.mock.calls[0]![1]!.body))).toEqual({ issue: A + "#q", title: "Keep or sell?", option: "keep" });
  });

  it.each([
    [409, { said: "It was answered before." }, "It was answered before."],
    [401, {}, "signed out"],
    [404, {}, "nobody knows yet"],
    [502, "<html>Bad gateway</html>", "can not be reached now"],
  ])("keeps his words when the reply is %i", async (status, body, said) => {
    vi.stubGlobal("fetch", reply(status, body));
    mount(at, ask(), {}, [], "answer");
    await waitFor(() => expect(form()).toBeTruthy(), { timeout: 3000 });
    const field = form()!.querySelector("textarea")!;
    expect((button("Answer") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field, { target: { value: "  Paint it red.  " } });
    fireEvent.click(button("Answer"));
    await waitFor(() => expect(form()!.textContent).toContain(said));
    expect(form()!.querySelector("textarea")!.value).toBe("  Paint it red.  ");
  });

  it("says so, and gives his words back, when another answers while he writes", async () => {
    const core = mount(at, ask(), {}, [], "answer");
    await waitFor(() => expect(form()).toBeTruthy(), { timeout: 3000 });
    fireEvent.change(form()!.querySelector("textarea")!, { target: { value: "Paint it red." } });
    act(() => core.setForm(A, ask({ state: "CLOSED", close: { result: "DONE", proof: { kind: "ANSWER", value: "Blue." } } })[A]));
    await waitFor(() => expect(form()!.textContent).toContain("can no longer be answered"), { timeout: 3000 });
    expect(form()!.textContent).toContain("Paint it red.");
  });

  it("goes on sending when the question closes before the reply, and never says his words were not sent", async () => {
    let answer = (_: Response) => {};
    vi.stubGlobal("fetch", () => new Promise<Response>((done) => (answer = done)));
    const core = mount(at, ask(), {}, [], "answer");
    await waitFor(() => expect(form()).toBeTruthy(), { timeout: 3000 });
    fireEvent.change(form()!.querySelector("textarea")!, { target: { value: "Paint it red." } });
    fireEvent.click(button("Answer"));
    act(() => core.setForm(A, ask({ state: "CLOSED", close: { result: "DONE", proof: { kind: "ANSWER", value: "Paint it red." } } })[A]));
    await waitFor(() => expect(document.body.textContent).toContain("answeredquestion"), { timeout: 3000 });
    expect(form()!.textContent).toContain("Sending");
    await act(async () => answer(new Response("<html>Gateway timeout</html>", { status: 504 })));
    await waitFor(() => expect(form()!.textContent).toContain("perhaps by what you sent: Paint it red."));
    expect(form()!.textContent).not.toContain("not sent");
  });

  it("is offered in the canvas page's pane too, in his own words though there are options", async () => {
    const send = reply(200, { said: "Written, Mill Lead knows." });
    vi.stubGlobal("fetch", send);
    vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    const at = "#/local/" + encodeURIComponent(A) + "/q";
    mount(at, ask({ options: ["keep", "sell"] }), {}, [{ id: B, name: "Some seat", target: "gone", form: { chartered: { root: B } } }], "answer");
    await waitFor(() => expect(form()).toBeTruthy(), { timeout: 4000 });
    fireEvent.change(form()!.querySelector("textarea")!, { target: { value: "Neither, lend it." } });
    fireEvent.click(button("Answer"));
    await waitFor(() => expect(form()!.textContent).toContain("Mill Lead knows"));
    await waitFor(() => expect(document.querySelector(".zr-stage-title")!.textContent).toContain("answered"));
    expect(JSON.parse(String(send.mock.calls[0]![1]!.body))).toEqual({ issue: A + "#q", title: "Keep or sell?", text: "Neither, lend it." });
  });

  it("works on the made-up mill, which waits for him and closes the question", async () => {
    mount("#/tree/story/mill/c0de000000c3", {});
    await waitFor(() => expect(form()).toBeTruthy(), { timeout: 3000 });
    expect(document.querySelector(".ot-story button")!.textContent).toBe("Play");
    fireEvent.click(button("sell"));
    fireEvent.click(button("Answer: sell"));
    await waitFor(() => expect(form()!.textContent).toContain("Written, Mill Lead knows."));
    expect(rows().find((r) => r.dataset.id === "c0de000000c3")!.textContent).toContain("answered");
  });
});

describe("a line with nothing behind it", () => {
  it("unfolds on a tap instead of opening an empty sheet", async () => {
    const issues = Object.fromEntries(Array.from({ length: 70 }, (_, i) => ["k" + i, { form: B, title: "Dig " + i, type: "WORK", state: "NEW", priority: "NEXT", asked_at: "2026-01-05T08:00:00Z" }]));
    mount("#/tree/queue", {}, {}, [{ id: A, name: "august index Mill Lead", target: "", form: { august_index: { spec: 1, owner: { name: "Mill Lead" }, issues } } }]);
    await waitFor(() => expect(ids()).toEqual(["queue:" + A]), { timeout: 3000 });
    await waitFor(() => expect(document.querySelector(".zr-tv")!.getAttribute("data-standing")).toBe("live"));
    fireEvent.click(rows()[0]!.querySelector(".zr-ti-title")!);
    expect(rows()).toHaveLength(71);
    expect(window.location.hash).not.toContain("queue%3A");
  });
});

describe("a source over forms", () => {
  const over = (at: Map<string, FormRead>) => {
    const heard = new Map<string, () => void>();
    const forms: Forms = {
      read: (f) => at.get(f) ?? { look: "loading" },
      watch: (f, changed) => (heard.set(f, changed), () => void heard.delete(f)),
      live: () => true,
      roles: () => [],
      indexes: () => [],
      arias: () => ({}) as TreeState,
      watchRest: () => () => {},
    };
    return { heard, source: new FormsSource(forms, () => [A], (_roots, read, now) => augustTree(A, read, now)) };
  };

  it("tells of a claim that runs out while no form changes", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-01-05T12:00:00Z") });
    const { source } = over(new Map([[A, { look: "ready", root: { august: issue("a", { state: "CLAIMED", claim: { until: "2026-01-05T13:00:00Z" } }) } }]]));
    source.subscribe(() => {});
    expect(source.snapshot().nodes[0]!.state.word).toBe("claimed");
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(source.snapshot().nodes[0]!.state.word).toBe("new");
  });

  it("keeps no order from before the first picture, and says how far it is", async () => {
    vi.useFakeTimers();
    const at = new Map<string, FormRead>();
    const heard = new Map<string, () => void>();
    const orders: (number | undefined)[] = [];
    const forms: Forms = { read: (f) => at.get(f) ?? { look: "loading" }, watch: (f, changed) => (heard.set(f, changed), () => {}), live: () => true, roles: () => [], indexes: () => [], arias: () => ({}) as TreeState, watchRest: () => () => {} };
    const source = new FormsSource(forms, () => [A, B], (_roots, read, _now, before) => {
      orders.push(before?.nodes.length);
      return { nodes: [A, B].filter((f) => read(f).look === "ready").map((id) => ({ id, title: id, state: { word: "new", tone: "idle" as const } })), details: new Map(), left: 0, nextAt: Infinity };
    });
    source.subscribe(() => {});
    at.set(A, { look: "ready", root: {} });
    heard.get(A)!();
    await vi.advanceTimersByTimeAsync(100);
    expect([source.snapshot().standing, source.progress()]).toEqual(["loading", { of: 2, done: 1 }]);
    await vi.advanceTimersByTimeAsync(1450);
    expect(source.snapshot().standing).toBe("live");
    at.set(B, { look: "ready", root: {} });
    heard.get(B)!();
    await vi.advanceTimersByTimeAsync(100);
    expect(source.snapshot().nodes).toHaveLength(2);
    expect(orders).toEqual([undefined, undefined, undefined, 1]);
  });

  it("hands on the very same nodes when a form changes and nothing shown does", async () => {
    const at = new Map<string, FormRead>([[A, { look: "ready", root: { august: issue("a") } }]]);
    const { source, heard } = over(at);
    source.subscribe(() => {});
    const { nodes } = source.snapshot();
    at.set(A, { look: "ready", root: { august: issue("a", { comments: { c: { text: "a word" } } }), seen_at: 5 } });
    heard.get(A)!();
    await Promise.resolve();
    expect(source.snapshot().nodes).toBe(nodes);
    at.set(A, { look: "ready", root: { august: issue("a", { title: "Other" }) } });
    heard.get(A)!();
    await Promise.resolve();
    expect(source.snapshot().nodes).not.toBe(nodes);
  });

  it("waits for every form it asked for, and never past its limit", async () => {
    vi.useFakeTimers();
    const at = new Map<string, FormRead>();
    const { source, heard } = over(at);
    source.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(600);
    at.set(A, { look: "ready", root: { august: issue("a", { children: { b: { form: B } } }) } });
    heard.get(A)!();
    await vi.advanceTimersByTimeAsync(850);
    expect(source.snapshot().standing).toBe("loading");
    await vi.advanceTimersByTimeAsync(100);
    expect(source.snapshot().standing).toBe("live");
  });

  it("follows the forms it needs and lets go of the others", async () => {
    const at = new Map<string, FormRead>([[A, { look: "ready", root: { august: issue("a", { children: { b: { form: B } } }) } }], [B, { look: "ready", root: { august: issue("b") } }]]);
    const { source, heard } = over(at);
    const leave = source.subscribe(() => {});
    expect([...heard.keys()]).toEqual([A, B]);
    at.set(A, { look: "ready", root: { august: issue("a") } });
    heard.get(A)!();
    await Promise.resolve();
    expect([...heard.keys()]).toEqual([A]);
    leave();
    expect(heard.size).toBe(0);
  });
});
