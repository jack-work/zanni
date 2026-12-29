import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockEndpoint } from "./mock";
import type { AriaClient } from "figaro-forms/aria";

const chunk = { fail: true, attempts: 0 };

let client: AriaClient;

async function open() {
  vi.resetModules();
  vi.doMock("../../packages/react/src/jotai/components/pit-views", async (original) => {
    chunk.attempts++;
    if (chunk.fail) throw new TypeError("Failed to fetch dynamically imported module");
    return original();
  });
  const { App } = await import("../src/app");
  const { bootAtom } = await import("zanni-react/jotai");
  ({ client } = mockEndpoint(1));
  window.location.hash = "#/";
  const store = createStore();
  store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "" });
  return render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
}

function setOnline(on: boolean) {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
}

async function openTree() {
  await waitFor(() => expect(document.querySelector(".zr-pit-knob")).toBeTruthy());
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Open controls" }));
  });
  act(() => {
    fireEvent.click(document.querySelector(".zr-pit-row[data-action='tree']")!);
  });
  return screen.findByRole("dialog", { name: "Tree" });
}

afterEach(() => {
  client?.close();
  window.location.hash = "";
  chunk.fail = true;
  chunk.attempts = 0;
  setOnline(true);
});

describe("a pit views chunk that will not load", { timeout: 20_000 }, () => {
  it("keeps the app and the way back, says the app may have changed, and offers a retry and a reload", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    await open();
    const dialog = await openTree();
    const note = await within(dialog).findByRole("alert");
    expect(note.textContent).toMatch(/did not load/);
    expect(document.querySelector(".fw")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: /^Back to / })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Reload the app" })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 0));
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("loads the view on Try again once the chunk is there", async () => {
    await open();
    const dialog = await openTree();
    await within(dialog).findByRole("alert");
    chunk.fail = false;
    act(() => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Try again" }));
    });
    await waitFor(() => expect(within(dialog).getByRole("tree")).toBeTruthy(), { timeout: 5000 });
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  it("says offline, offers no reload, and loads the view by itself when the connection comes back", async () => {
    setOnline(false);
    await open();
    const dialog = await openTree();
    const note = await within(dialog).findByRole("alert");
    expect(note.textContent).toMatch(/^Offline/);
    expect(within(dialog).queryByRole("button", { name: "Reload the app" })).toBeNull();
    const offlineAttempts = chunk.attempts;
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/^Offline/);
    chunk.fail = false;
    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(within(dialog).getByRole("tree")).toBeTruthy(), { timeout: 5000 });
    expect(chunk.attempts - offlineAttempts).toBe(1);
  });

  it("loads the view when the connection came back after the offline note drew but before it listened", async () => {
    setOnline(false);
    let missed = false;
    let offlineAttempts = 0;
    const listen = window.addEventListener.bind(window);
    const spy = vi.spyOn(window, "addEventListener").mockImplementation((type, ...rest) => {
      const note = document.querySelector("[role='alert']")?.textContent ?? "";
      if (!missed && type === "online" && note.startsWith("Offline")) {
        missed = true;
        offlineAttempts = chunk.attempts;
        chunk.fail = false;
        setOnline(true);
        window.dispatchEvent(new Event("online"));
      }
      listen(type, ...(rest as [EventListenerOrEventListenerObject]));
    });
    try {
      await open();
      const dialog = await openTree();
      await waitFor(() => expect(within(dialog).getByRole("tree")).toBeTruthy(), { timeout: 5000 });
      expect(missed).toBe(true);
      expect(chunk.attempts - offlineAttempts).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("tries the chunk again when the view is opened again after Back", async () => {
    await open();
    let dialog = await openTree();
    await within(dialog).findByRole("alert");
    chunk.fail = false;
    act(() => {
      fireEvent.click(within(dialog).getByRole("button", { name: /^Back to / }));
    });
    act(() => {
      fireEvent.click(document.querySelector(".zr-pit-row[data-action='tree']")!);
    });
    dialog = await screen.findByRole("dialog", { name: "Tree" });
    await waitFor(() => expect(within(dialog).getByRole("tree")).toBeTruthy(), { timeout: 5000 });
  });
});
