import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bootAtom } from "zanni-react/jotai";
import { App } from "../src/app";
import { mockEndpoint } from "./mock";

vi.mock("../src/order-place", () => ({
  default: () => {
    throw new Error("broken on purpose");
  },
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = "";
});

describe("Order that breaks inside fig", () => {
  it("leaves the chat behind it as it was, and leads back", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { core, client } = mockEndpoint();
    const chat = "#/local/" + core.ids.main;
    window.location.hash = chat;
    const store = createStore();
    store.set(bootAtom, { stores: { local: client }, store: "local", audioUrl: "", sttUrl: "", mark: "", order: { Count: () => null, placeOf: () => "#/order" } });
    render(<Provider store={store}><App /></Provider>);
    await waitFor(() => expect(document.querySelector(".nodi-turn")).toBeTruthy(), { timeout: 4000 });
    const turns = document.querySelector(".nodi-turns");
    window.location.hash = "#/order";
    const said = await waitFor(() => screen.getByRole("alert"), { timeout: 4000 });
    expect(said.textContent).toContain("Order could not be drawn.");
    expect(said.querySelector("a")!.getAttribute("href")).toBe(chat);
    expect(document.querySelector(".fw-chat .nodi-turns")).toBe(turns);
    window.location.hash = chat;
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(document.querySelector(".fw-chat .nodi-turns")).toBe(turns);
  });
});
