import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AriaClient } from "figaro-forms/aria";
import { bootAtom, newFigaroAtom } from "zanni-react/jotai";
import { App } from "../src/app";
import { mockEndpoint } from "./mock";

const MAIN = "c0ffee01".repeat(4);

let client: AriaClient;
let store: ReturnType<typeof createStore>;

const row = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const tap = (el: HTMLElement) => act(() => void fireEvent.click(el));
const live = () => waitFor(() => expect(row(".fw").dataset.link).toBe("live"));

beforeEach(async () => {
  localStorage.clear();
  ({ client } = mockEndpoint(1));
  window.location.hash = "#/home/" + MAIN;
  store = createStore();
  store.set(bootAtom, {
    stores: { home: client },
    store: "home",
    audioUrl: "audio",
    sttUrl: "stt",
    mark: "",
    signOut: "https://login.example/logout",
    look: { Says: () => <>Registro, dark</>, View: () => <p>looks here</p> },
    order: { Count: () => null, placeOf: (aria) => "#/order/" + aria },
  });
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
  await live();
});

afterEach(() => {
  client.close();
  window.location.hash = "";
});

async function settings() {
  tap(screen.getByRole("button", { name: "Open controls" }));
  tap(screen.getByRole("button", { name: "Settings" }));
  await waitFor(() => expect(row(".fw-set")).toBeTruthy());
}

const group = (id: string) => row("[data-action=setting][data-id=" + id + "]");

describe("the settings behind the gear", () => {
  it("has a line for each group that says how it stands, and none for notifications without a server", async () => {
    await settings();
    const lines = [...document.querySelectorAll<HTMLElement>("[data-action=setting]")];
    expect(lines.map((n) => [n.dataset.id, n.querySelector(".zr-pit-row-sub")!.textContent])).toEqual([
      ["voice", "Replies stay silent"],
      ["look", "Registro, dark"],
      ["new", "In the default outfit"],
      ["device", "Signed in and connected"],
    ]);
  });

  it("opens one group at a time", async () => {
    await settings();
    tap(group("look"));
    expect(screen.getByText("looks here")).toBeTruthy();
    tap(group("device"));
    expect(screen.queryByText("looks here")).toBeNull();
    expect(row("[data-action=sign-out]")).toBeTruthy();
    tap(group("device"));
    expect(row("[data-action=sign-out]")).toBeNull();
  });

  it("keeps the outfit for new chats, and New starts in it", async () => {
    await settings();
    tap(group("new"));
    await waitFor(() => expect(row("[data-action=new-outfit][data-id=opus5-ant]")).toBeTruthy());
    tap(row("[data-action=new-outfit][data-id=opus5-ant]"));
    expect(group("new").textContent).toContain("In the outfit opus5-ant");
    expect(localStorage.getItem("fw.new.outfit")).toBe("opus5-ant");
    tap(row(".fw-pit-back"));
    tap(row("[data-action=new]"));
    expect(store.get(newFigaroAtom).outfits).toBe("opus5-ant");
  });
});

describe("the menu at the chat's name", () => {
  const name = () => row(".fw-status-name");
  const menu = () => row(".fw-menu");

  it("holds what belongs to this chat, and closes on the name, Escape and beside it", async () => {
    tap(name());
    const ids = [...menu().querySelectorAll<HTMLElement>("[data-action]")].map((n) => n.dataset.action);
    expect(ids).toEqual(["tail-fork", "fork-at", "queue", "models", "outfits", "state", "place"]);
    tap(name());
    expect(menu()).toBeNull();
    tap(name());
    act(() => void fireEvent.keyDown(document, { key: "Escape" }));
    expect(menu()).toBeNull();
    tap(name());
    tap(row(".fw-menu-scrim"));
    expect(menu()).toBeNull();
  });

  it("opens a view of the drawer in one tap", async () => {
    tap(name());
    tap(menu().querySelector<HTMLElement>("[data-action=state]")!);
    expect(menu()).toBeNull();
    expect(await screen.findByRole("dialog", { name: "State" })).toBeTruthy();
  });

  it("leads to its place in Order", () => {
    tap(name());
    tap(menu().querySelector<HTMLElement>("[data-action=place]")!);
    expect(window.location.hash).toBe("#/order/" + MAIN);
  });

  it("is gone in another chat", async () => {
    tap(name());
    act(() => void (window.location.hash = "#/home/" + "c0ffee02".repeat(4)));
    await waitFor(() => expect(menu()).toBeNull());
  });
});
