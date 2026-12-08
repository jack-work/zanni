import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AriaClient } from "figaro-forms/aria";
import { App } from "../src/order/app";
import { orderClientAtom } from "../src/order/state";
import { mock } from "./mock";

const ROOTS = "@7e1a00000000000000000000000000ff";
const A = "@7e1a0000000000000000000000000001";
const B = "@7e1a0000000000000000000000000002";
const C = "@7e1a0000000000000000000000000003";
const D = "@7e1a0000000000000000000000000004";

const issue = (o: Record<string, unknown>) => ({ praxis: { topic: "orchard", k: 0, n: 1, status: "claimed", summary: "invented", ...o } });

function tree() {
  return {
    [ROOTS]: { rows: [{ form: A, topic: "orchard", status: "split", updated_at: "2026-01-01T00:00:00Z" }] },
    [A]: issue({ status: "split", summary: "Plan the planting", children: [{ number: 2, k: 1, summary: "Survey", status: "in-progress", form: B }, { number: 3, k: 2, summary: "Dig", status: "done", form: C }] }),
    [B]: issue({ k: 1, n: 2, number: 2, parent_form: A, status: "in-progress", summary: "Survey the slope", delivers: "A map", assignee: "ant-7", prs: [12], path: [{ k: 2, n: 5 }], size: "S", files: ["map.txt"] }),
    [C]: issue({ k: 2, n: 2, number: 3, parent_form: A, status: "done", summary: "Dig the rows", children: [{ number: 4, k: 1, summary: "Mark them", status: "done", form: D }] }),
    [D]: issue({ k: 1, n: 1, number: 4, parent_form: C, status: "done", summary: "Mark the rows" }),
  };
}

function mount(search = "?roots=" + ROOTS, hash = "#/issues", forms: Record<string, unknown> = tree(), denied: Record<string, string> = {}) {
  window.history.replaceState(null, "", "/" + search + hash);
  const core = (mock as unknown as { create(o: object): any }).create({ step: 1, forms, denied });
  const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
  const store = createStore();
  store.set(orderClientAtom, client);
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
  return core;
}

const rows = (): string[] => [...document.querySelectorAll(".oi-row")].map((r) => r.getAttribute("data-key") ?? "");
const row = (key: string): HTMLElement => document.querySelector<HTMLElement>(`.oi-row[data-key="${key}"]`)!;
const detail = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-field="detail"]');
const fact = (name: string): string | null => detail()?.querySelector(`[data-field=${name}] dd`)?.textContent ?? null;
const shown = (keys: string[]) =>
  waitFor(
    () => {
      expect(rows()).toEqual(keys);
      expect(document.querySelectorAll('.oi-row[data-problem="loading"]')).toHaveLength(0);
    },
    { timeout: 3000 },
  );
const key = (el: HTMLElement, k: string) => fireEvent.keyDown(el, { key: k });

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("the issues page: the tree", () => {
  it("finds an issue under a folded branch, shows its trail only, and selects it on Enter", async () => {
    mount();
    await shown([A, B, C]);
    const box = screen.getByRole("searchbox", { name: "Find on this page" });
    fireEvent.change(box, { target: { value: "mark" } });
    await shown([A, C, D]);
    expect(document.querySelector('[data-field="found"]')!.textContent).toBe("1 match");
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(row(D).getAttribute("aria-selected")).toBe("true"));
    fireEvent.change(box, { target: { value: "" } });
    await waitFor(() => expect(rows()).toContain(B));
  });

  it("draws the roots, opens what is under way and folds what is done", async () => {
    mount();
    await shown([A, B, C]);
    expect(row(A).getAttribute("aria-expanded")).toBe("true");
    expect(row(C).getAttribute("aria-expanded")).toBe("false");
    expect(row(B).getAttribute("data-status")).toBe("in-progress");
    expect(row(C).getAttribute("data-status")).toBe("done");
    expect(row(B).getAttribute("aria-level")).toBe("2");
    expect(document.querySelector('[data-field="counts"]')!.textContent).toContain("4 issues");
  });

  it("opens and closes a branch from its twisty without selecting it", async () => {
    mount();
    await shown([A, B, C]);
    fireEvent.click(row(C).querySelector(".oi-twist")!);
    await shown([A, B, C, D]);
    expect(detail()?.getAttribute("data-key")).toBeUndefined();
    fireEvent.click(row(C).querySelector(".oi-twist")!);
    await shown([A, B, C]);
  });

  it("selects a node into the address and shows its detail", async () => {
    mount();
    await shown([A, B, C]);
    fireEvent.click(row(B));
    await waitFor(() => expect(window.location.hash).toBe("#/issues/" + encodeURIComponent(B)));
    expect(row(B).getAttribute("aria-selected")).toBe("true");
    expect(detail()!.querySelector(".og-title")!.textContent).toBe("Survey the slope");
    expect(fact("status")).toContain("in-progress");
    expect(fact("assignee")).toBe("ant-7");
    expect(fact("prs")).toBe("#12");
    expect(fact("delivers")).toBe("A map");
    expect(fact("parent")).toBe("Plan the planting");
    expect(detail()!.querySelector(".og-sub-title")!.textContent).toContain("[2-5][1-2]");
    expect(detail()!.querySelector('[data-field="leaf"]')!.textContent).toContain("map.txt");
  });

  it("opens a deep link with its ancestors open and the node selected", async () => {
    mount("?roots=" + ROOTS, "#/issues/" + encodeURIComponent(D));
    await shown([A, B, C, D]);
    expect(row(D).getAttribute("aria-selected")).toBe("true");
    expect(detail()!.getAttribute("data-key")).toBe(D);
  });

  it("opens the new trail when the selected node moves under a folded parent", async () => {
    const forms = tree();
    const core = mount("?roots=" + ROOTS, "#/issues/" + encodeURIComponent(D), forms);
    await shown([A, B, C, D]);
    const E = "@7e1a0000000000000000000000000005";
    core.setForm(E, issue({ k: 3, n: 3, number: 5, parent_form: A, status: "done", summary: "Fence it", children: [{ number: 4, k: 1, summary: "Mark them", status: "done", form: D }] }));
    core.setForm(A, issue({ ...(forms[A].praxis as object), children: [...((forms[A].praxis as unknown as { children: object[] }).children), { number: 5, k: 3, summary: "Fence it", status: "done", form: E }] }));
    await shown([A, B, C, D, E]);
    core.setForm(D, issue({ ...(forms[D].praxis as object), parent_form: E }));
    core.setForm(C, issue({ k: 2, n: 2, number: 3, parent_form: A, status: "done", summary: "Dig the rows" }));
    await shown([A, B, C, E, D]);
    expect(row(D).getAttribute("aria-selected")).toBe("true");
  });

  it("opens a deep link to a form the roots form does not list, from its parent_form", async () => {
    mount("", "#/issues/" + encodeURIComponent(D));
    await shown([A, B, C, D]);
    expect(row(D).getAttribute("aria-selected")).toBe("true");
  });

  it("walks with the arrow keys: right opens, left closes then climbs, enter selects", async () => {
    mount();
    await shown([A, B, C]);
    const list = document.querySelector<HTMLElement>('[role="tree"]')!;
    expect(row(A).tabIndex).toBe(0);
    expect(row(B).tabIndex).toBe(-1);
    key(row(A), "ArrowDown");
    await waitFor(() => expect(document.activeElement).toBe(row(B)));
    key(row(B), "ArrowDown");
    await waitFor(() => expect(document.activeElement).toBe(row(C)));
    key(row(C), "ArrowRight");
    await shown([A, B, C, D]);
    key(row(C), "ArrowRight");
    await waitFor(() => expect(document.activeElement).toBe(row(D)));
    key(row(D), "ArrowLeft");
    await waitFor(() => expect(document.activeElement).toBe(row(C)));
    key(row(C), "ArrowLeft");
    await shown([A, B, C]);
    key(row(C), "Enter");
    await waitFor(() => expect(detail()?.getAttribute("data-key")).toBe(C));
    await shown([A, B, C, D]);
    key(row(C), "Home");
    await waitFor(() => expect(document.activeElement).toBe(row(A)));
    key(row(A), "End");
    await waitFor(() => expect(document.activeElement).toBe(row(D)));
    expect(list.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  });

  it("grows when a pending child is minted and keeps the selection on it", async () => {
    const forms = tree();
    forms[A] = issue({ status: "split", summary: "Plan the planting", children: [{ id: "c0ffee112233", state: "pending", k: 1, summary: "Survey", status: "claimed" }] });
    const core = mount("?roots=" + ROOTS, "#/issues/pending%3Ac0ffee112233", forms);
    await shown([A, "pending:c0ffee112233"]);
    expect(row("pending:c0ffee112233").getAttribute("data-kind")).toBe("pending");
    expect(row("pending:c0ffee112233").getAttribute("aria-selected")).toBe("true");
    expect(detail()!.querySelector('[data-field="pending"]')).not.toBeNull();
    act(() => {
      core.setForm(B, tree()[B]);
      core.setForm(A, issue({ status: "split", summary: "Plan the planting", children: [{ id: "c0ffee112233", state: "minted", number: 2, k: 1, summary: "Survey", status: "in-progress", form: B }] }));
    });
    await shown([A, B]);
    expect(row(B).getAttribute("data-kind")).toBe("issue");
    await waitFor(() => expect(row(B).getAttribute("aria-selected")).toBe("true"));
    await waitFor(() => expect(window.location.hash).toBe("#/issues/" + encodeURIComponent(B)));
    act(() => core.setForm(B, { praxis: { ...(tree()[B].praxis as object), status: "done" } }));
    await waitFor(() => expect(row(B).getAttribute("data-status")).toBe("done"));
  });

  it("shows a work order's owner, lane, queue and blockers, and marks the blocking rows", async () => {
    const forms = tree();
    const b = forms[B].praxis as Record<string, unknown>;
    Object.assign(b, { owner: "Widget Engineer", lane: "c0ffee00c0ffee00c0ffee00c0ffee00", blocked_by: [C], queue: { form: "@c0de0101", entry: "c0ffee0001", state: "review", priority: 1, attention: "owner", state_at: "" } });
    mount("?roots=" + ROOTS, "#/issues/" + encodeURIComponent(B), forms);
    await waitFor(() => expect(fact("owner")).toBe("Widget Engineer"), { timeout: 3000 });
    expect(fact("lane")).toBe("c0ffee00c0ffee00c0ffee00c0ffee00");
    expect(fact("priority")).toBe("1");
    expect(fact("attention")).toBe("owner");
    expect(detail()!.querySelector<HTMLAnchorElement>("[data-field=queue_entry] a")!.getAttribute("href")).toContain(encodeURIComponent("@c0de0101") + "/c0ffee0001");
    expect(row(B).querySelector('[data-field="blocked-by"]')?.textContent).toContain("1");
    expect(row(C).getAttribute("data-link")).toBe("blocker");
    fireEvent.click(detail()!.querySelector<HTMLButtonElement>("[data-field=blocked-by] button")!);
    await waitFor(() => expect(detail()!.getAttribute("data-key")).toBe(C));
    expect(detail()!.querySelector("[data-field=blocks]")?.textContent).toContain("Survey");
    expect(row(B).getAttribute("data-link")).toBe("blocked");
  });

  it("lists a blocker repeated in blocked_by once, with no clashing React keys", async () => {
    const forms = tree();
    Object.assign(forms[B].praxis as Record<string, unknown>, { blocked_by: [C, C, C] });
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    mount("?roots=" + ROOTS, "#/issues/" + encodeURIComponent(B), forms);
    await waitFor(() => expect(detail()!.querySelectorAll("[data-field=blocked-by] li")).toHaveLength(1), { timeout: 3000 });
    expect(row(B).querySelector('[data-field="blocked-by"]')?.textContent).toContain("1");
    fireEvent.click(detail()!.querySelector<HTMLButtonElement>("[data-field=blocked-by] button")!);
    await waitFor(() => expect(detail()!.querySelectorAll("[data-field=blocks] li")).toHaveLength(1));
    expect(said.mock.calls.filter((c) => String(c[0]).includes("same key"))).toEqual([]);
    said.mockRestore();
  });

  it("says how many pieces past the cap an issue lists and does not draw them", async () => {
    const forms = tree();
    (forms[A].praxis as Record<string, unknown>).children = Array.from({ length: 600 }, (_, i) => ({ id: "c0ffee" + String(i).padStart(6, "0"), state: "pending", k: i + 1, summary: "piece " + i, status: "claimed" }));
    mount("?roots=" + ROOTS, "#/issues/" + encodeURIComponent(A), forms);
    await waitFor(() => expect(row(A)?.querySelector('[data-field="dropped"]')?.textContent).toBe("+100 not shown"), { timeout: 3000 });
    expect(document.querySelector('[data-field="dropped-note"]')?.textContent).toBe(A + " lists 100 pieces past the first 500; they are not shown or followed.");
    expect(detail()!.querySelector('[data-field="dropped"]')?.textContent).toContain("100 more pieces");
  });

  it("says when the page has reached its follow limit, and names at most 20 problem forms", async () => {
    const forms: Record<string, unknown> = tree();
    const mid = (i: number): string => "@7e1a" + String(1000 + i).padStart(28, "0");
    ((forms[A] as { praxis: Record<string, unknown> }).praxis).children = Array.from({ length: 11 }, (_, i) => ({ number: i, form: mid(i) }));
    for (let i = 0; i < 11; i++) forms[mid(i)] = issue({ k: i + 1, status: "split", parent_form: A, children: Array.from({ length: 500 }, (_, j) => ({ number: j, form: "@not-a-form-" + j })) });
    mount("?roots=" + ROOTS, "#/issues/" + encodeURIComponent(A), forms);
    await waitFor(() => expect(document.querySelector('[data-field="unfunded-note"]')?.textContent).toMatch(/^The page follows at most 5000 pieces; \d+ more are listed and not shown or followed\.$/), { timeout: 5000 });
    await waitFor(() => expect(document.querySelector('[data-field="problems"]')?.textContent).toMatch(/, and \d+ more$/), { timeout: 5000 });
    expect(document.querySelector('[data-field="problems"]')!.textContent!.split("(badform)").length - 1).toBe(20);
  });

  it("draws a window of a long list, not every row, and brings a far row in when it is reached", async () => {
    const forms = tree();
    const N = 450;
    (forms[A].praxis as Record<string, unknown>).children = Array.from({ length: N }, (_, i) => ({ id: "c0ffee" + String(i).padStart(6, "0"), state: "pending", k: i + 1, summary: "piece " + i, status: "claimed" }));
    mount("?roots=" + ROOTS, "#/issues/" + encodeURIComponent("pending:c0ffee000440"), forms);
    await waitFor(() => expect(document.querySelector('[role="tree"]')?.getAttribute("data-rows")).toBe(String(N + 1)), { timeout: 3000 });
    await waitFor(() => expect(row("pending:c0ffee000440")?.getAttribute("aria-selected")).toBe("true"));
    expect(document.querySelectorAll(".oi-row").length).toBeLessThan(200);
    const list = document.querySelector<HTMLElement>('[role="tree"]')!;
    key(row("pending:c0ffee000440"), "Home");
    await waitFor(() => expect(document.activeElement).toBe(row(A)));
    key(row(A), "End");
    await waitFor(() => expect(document.activeElement).toBe(row("pending:c0ffee000449")));
    expect(document.querySelectorAll(".oi-row").length).toBeLessThan(200);
    expect(list.querySelectorAll(".oi-gap").length).toBeGreaterThan(0);
  });

  it("names a form that is not there and a roots form that is not there", async () => {
    const forms = tree();
    delete (forms as Record<string, unknown>)[B];
    mount("?roots=" + ROOTS + ",@7e1a00000000000000000000000000fe", "#/issues", forms);
    await waitFor(() => expect(document.querySelector('[data-field="problems"]')?.textContent).toContain("(gone)"), { timeout: 3000 });
    expect(row(B).getAttribute("data-problem")).toBe("gone");
    expect(row(B).textContent).toContain("Survey");
    await waitFor(() => expect(document.querySelector('[data-field="roots-note"]')?.textContent).toContain("@7e1a00000000000000000000000000fe: gone"));
  });

  it("names a roots row whose form the door refuses, and keeps the row's topic and status", async () => {
    const forms = tree();
    (forms[ROOTS].rows as unknown[]).push({ form: D, topic: "locked", status: "split", updated_at: "2025-01-01T00:00:00Z" });
    delete (forms as Record<string, unknown>)[D];
    (forms[C].praxis as Record<string, unknown>).children = [];
    mount("?roots=" + ROOTS, "#/issues", forms, { [D]: "no grant names this form" });
    await waitFor(() => expect(row(D)?.getAttribute("data-problem")).toBe("refused"), { timeout: 3000 });
    expect(row(D).getAttribute("data-status")).toBe("split");
    expect(row(D).textContent).toContain("locked");
    expect(document.querySelector('[data-field="problems"]')?.textContent).toContain(D + " (refused)");
  });

  it("names a form deleted while it is followed and keeps its place from the parent's entry", async () => {
    const core = mount();
    await shown([A, B, C]);
    core.dropForm(B);
    await waitFor(() => expect(row(B).getAttribute("data-problem")).toBe("gone"), { timeout: 3000 });
    expect(row(B).textContent).toContain("Survey");
    expect(rows()).toEqual([A, B, C]);
  });

  it("says no roots form is named when there is none and no deep link", async () => {
    mount("", "#/issues");
    await waitFor(() => expect(document.querySelector('[data-field="no-roots"]')).not.toBeNull());
    expect(document.querySelector('[data-field="empty"]')).not.toBeNull();
  });

  it("links to the graph and back, and leaves the graph route to the graph", async () => {
    mount();
    await shown([A, B, C]);
    expect(document.querySelector<HTMLAnchorElement>(".ord-nav")!.getAttribute("href")).toBe("#/");
  });

  it("carries the same three page links as the other order pages, this one marked current", async () => {
    mount();
    await shown([A, B, C]);
    const navs = [...document.querySelectorAll<HTMLAnchorElement>(".ord-bar nav .ord-nav")];
    expect(navs.map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([
      ["Work orders", "#/", null],
      ["Asks", "#/asks", null],
      ["Issues", "#/issues", "page"],
    ]);
    expect(document.title).toBe("Issues");
  });
});
