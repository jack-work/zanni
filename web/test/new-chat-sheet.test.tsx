import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AriaClient } from "figaro-forms/aria";
import { bootAtom, composerAtom, newOutfitAtom } from "zanni-react/jotai";
import { App } from "../src/app";
import { mockEndpoint } from "./mock";

const MAIN = "c0ffee01".repeat(4);

let core: ReturnType<typeof mockEndpoint>["core"];
let client: AriaClient;
let store: ReturnType<typeof createStore>;

const row = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const tap = (el: HTMLElement) => act(() => void fireEvent.click(el));
const sheet = () => row(".fw-new-form");
const words = () => row(".fw-new-form textarea") as HTMLTextAreaElement;
const press = () => tap(row(".fw-new-form button[type=submit]"));
const choice = (name: string) => row('[data-action=pick-outfit][data-id="' + name + '"]');
const created = () => core.calls.filter((c) => c.method === "figaro.create").map((c) => c.params);

async function open(o: { kept?: string; takes?: string[]; listFails?: boolean } = {}) {
  ({ core, client } = mockEndpoint(1, 3000, o.takes));
  if (o.listFails) {
    const call = client.connection.call.bind(client.connection);
    (client.connection as { call: unknown }).call = (method: string, params: unknown) => (method === "angelus.outfits" ? Promise.reject(new Error("no list today")) : call(method, params as never));
  }
  window.location.hash = "#/home/" + MAIN;
  store = createStore();
  store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "" });
  store.set(newOutfitAtom, o.kept ?? "");
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
  await waitFor(() => expect(row(".fw").dataset.link).toBe("live"));
  tap(screen.getByRole("button", { name: "Open controls" }));
  tap(row("[data-action=new]"));
  await waitFor(() => expect(sheet()).toBeTruthy());
}

async function unfold() {
  tap(row("[data-action=outfit-choice]"));
  await waitFor(() => expect(choice("opus5-ant")).toBeTruthy());
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  client.close();
  window.location.hash = "";
});

describe("the outfit of a new chat", () => {
  it("is chosen from what figaro lists, the default first, and the message is the only thing to type", async () => {
    await open();
    expect(sheet().querySelectorAll("input")).toHaveLength(0);
    expect(row("[data-action=outfit-choice]").textContent).toContain("Default");
    await unfold();
    expect([...document.querySelectorAll<HTMLElement>("[data-action=pick-outfit]")].map((n) => n.dataset.id)).toEqual(["", "opus5-ant", "default"]);
    expect(choice("").getAttribute("aria-pressed")).toBe("true");
    press();
    await waitFor(() => expect(created()).toEqual([{}]));
  });

  it("can be several, in the order of the taps, and a second tap takes one away", async () => {
    await open();
    await unfold();
    tap(choice("default"));
    tap(choice("opus5-ant"));
    expect(row("[data-action=outfit-choice]").textContent).toContain("default, opus5-ant");
    expect(choice("opus5-ant").textContent).toContain("2");
    tap(choice("default"));
    press();
    await waitFor(() => expect(created()).toEqual([{ outfits: ["opus5-ant"] }]));
  });

  it("is left out when it was kept and figaro has it no more, and the sheet says so", async () => {
    await open({ kept: "sonn4-old" });
    await waitFor(() => expect(sheet().textContent).toContain("No outfit sonn4-old any more: left out."));
    press();
    await waitFor(() => expect(created()).toEqual([{}]));
  });

  it("is left out as well when Create is pressed before the list is there, and the new chat says so", async () => {
    await open({ kept: "sonn4-old" });
    press();
    await waitFor(() => expect(window.location.hash).not.toContain(MAIN));
    expect(created()).toEqual([{}]);
    expect(store.get(composerAtom(window.location.hash.slice(2))).note).toBe("No outfit sonn4-old any more: left out.");
  });

  it("can be put back to the default when the list does not come", async () => {
    await open({ kept: "opus5-ant", listFails: true });
    tap(row("[data-action=outfit-choice]"));
    await waitFor(() => expect(sheet().textContent).toContain("No outfit list: no list today"));
    tap(choice(""));
    press();
    await waitFor(() => expect(created()).toEqual([{}]));
  });
});

describe("a refused Create", () => {
  it("says why beside the button, keeps the words, and one tap makes the chat without the outfit", async () => {
    await open({ kept: "opus5-ant", takes: ["default"] });
    act(() => void fireEvent.change(words(), { target: { value: "good evening" } }));
    press();
    await waitFor(() => expect(row(".fw-new-foot [role=alert]")?.textContent).toBe("Not created: figaro has no outfit opus5-ant."));
    expect(words().value).toBe("good evening");
    tap(row("[data-action=create-bare]"));
    await waitFor(() => expect(window.location.hash).not.toContain(MAIN));
    expect(created()).toEqual([{ outfits: ["opus5-ant"] }, {}]);
    await waitFor(() => expect(core.calls.some((c) => c.method === "figaro.qua" && c.params.text === "good evening")).toBe(true));
  });

  it("offers nothing of the kind when the outfit is not the reason", async () => {
    await open({ kept: "opus5-ant" });
    const call = client.connection.call.bind(client.connection);
    (client.connection as { call: unknown }).call = (method: string, params: unknown) => (method === "figaro.create" ? Promise.reject(new Error("the disk is full")) : call(method, params as never));
    press();
    await waitFor(() => expect(row(".fw-new-foot [role=alert]")?.textContent).toBe("Not created: the disk is full"));
    expect(row("[data-action=create-bare]")).toBeNull();
  });
});
