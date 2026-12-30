import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AriaClient } from "figaro-forms/aria";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Comedia } from "../src/comedia/app";
import type { Drawn } from "../src/order/drawn";
import { orderClientAtom } from "../src/order/state";
import { FormsSource, type Forms } from "../src/order/tree-forms";
import { mock } from "./mock";

const broken = vi.hoisted(() => ({ on: true }));
vi.mock("../../assets/albero/albero.js", async (real) => {
  const { default: albero } = (await real()) as { default: { mount: (...a: unknown[]) => unknown } };
  const mount = (...a: unknown[]) => {
    if (broken.on) throw new Error("broken on purpose");
    return albero.mount(...a);
  };
  return { default: { ...albero, mount } };
});

const SEAT = "@c0de0001c0de0001c0de0001c0de0001";
const HOLDER = "c0ffee01c0ffee01c0ffee01c0ffee01";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount() {
  window.history.replaceState(null, "", "/#/local/all/" + encodeURIComponent(SEAT));
  const root = { name: "Mill Lead", "role-name": "Mill Lead", "target-aria": HOLDER, chartered: { seat: "lead", root: SEAT }, note: "a line" };
  const core = (mock as unknown as { create(o: object): any }).create({ step: 1, roles: [{ id: SEAT, name: "Mill Lead", target: HOLDER, form: root }] });
  const store = createStore();
  store.set(orderClientAtom, new AriaClient({ dial: core.dial, retryMinMs: 5, retryMaxMs: 10 }));
  return render(<Provider store={store}><Comedia /></Provider>);
}

describe("a picture that can not be drawn", () => {
  it("leaves the bar, Find and the details, says what broke, and comes back", async () => {
    broken.on = true;
    mount();
    const said = await waitFor(() => screen.getByRole("alert"), { timeout: 4000 });
    expect(said.textContent).toContain("The picture could not be drawn.");
    expect(said.textContent).toContain("broken on purpose");
    expect(document.querySelector(".com-bar .com-find input")).toBeTruthy();
    await waitFor(() => expect(document.querySelector(".zr-stage-pane .zr-td-title")?.textContent).toBe("Mill Lead"));
    expect([...said.querySelectorAll(".com-plain button")].map((b) => b.textContent)).toContainEqual(expect.stringContaining("Mill Lead"));
    broken.on = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(document.querySelector(".zr-tp-sheet .ordine-viewport")).toBeTruthy());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("a tree that can not be made", () => {
  it("keeps the last one that could, and says what broke", () => {
    let bad = false;
    const good: Drawn = { nodes: [{ id: "a", title: "A", state: { word: "idle", tone: "idle" } }], details: new Map(), left: 0, nextAt: Infinity };
    let rest = () => {};
    const forms = { read: () => ({ look: "loading" }), watch: () => () => {}, live: () => true, watchRest: (f: () => void) => ((rest = f), () => {}) } as unknown as Forms;
    const source = new FormsSource(forms, () => [], () => {
      if (bad) throw new Error("no such wheel");
      return good;
    });
    source.subscribe(() => {});
    expect([source.fault(), source.snapshot().nodes.length]).toEqual(["", 1]);
    bad = true;
    rest();
    return waitFor(() => expect([source.fault(), source.snapshot().nodes.length]).toEqual(["no such wheel", 1]));
  });
});
