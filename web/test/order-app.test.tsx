import { readFileSync } from "node:fs";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import type { Dial } from "figaro-forms";
import { AriaClient } from "figaro-forms/aria";
import { App } from "../src/order/app";
import { orderClientAtom } from "../src/order/state";
import { mock } from "./mock";

type Role = { id: string; name: string; form: { queue?: Record<string, Record<string, unknown>> } & Record<string, unknown> };
const fixture = JSON.parse(readFileSync("test/fixtures/order-queues.json", "utf8")) as { roles: Role[]; topology: Record<string, string> };
const byName = (name: string): Role => fixture.roles.find((r) => r.name === name)!;
const widgetWork = byName("Widget Work");
const CROWN = "@c0de0001c0de0001c0de0001c0de0001";
const hash = (...parts: string[]): string => "#/" + parts.map(encodeURIComponent).join("/");

function mount(o: { roles?: Role[]; topology?: Record<string, string>; denied?: Record<string, string> } = {}) {
  if (!window.location.hash) window.location.hash = "#/";
  const core = (mock as unknown as { create(o: object): any }).create({ step: 1, roles: o.roles ?? fixture.roles, topology: o.topology ?? fixture.topology, denied: o.denied ?? {} });
  const gate = { down: false, refusing: false };
  const dial: Dial = (events) => {
    if (gate.down) return Promise.reject(new Error("the endpoint is down"));
    if (!gate.refusing) return core.dial(events);
    return core.dial(events).then((socket: unknown) => {
      setTimeout(() => events.closed("the session was refused"), 0);
      return socket;
    });
  };
  const client = new AriaClient({ dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40, sessionRefused: async () => gate.refusing });
  const store = createStore();
  store.set(orderClientAtom, client);
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
  return Object.assign(core, { gate, client });
}

const loseEndpoint = (core: ReturnType<typeof mount>): void => {
  core.gate.down = true;
  core.drop();
};

const LOADER = hash(CROWN, widgetWork.id, "brisk-loader");
const link = (): string | null => document.querySelector(".ord-status")!.getAttribute("data-link");
const sheet = (): HTMLElement => screen.getByRole("dialog", { name: "Work order" });
const openLoader = async (): Promise<HTMLElement> => {
  await waitFor(() => expect(within(sheet()).getByText("Amendments (1)")).toBeTruthy(), { timeout: 3000 });
  return sheet();
};

afterEach(() => {
  window.location.hash = "";
});

describe("the order page", () => {
  it.each(["#/", "#/asks", "#/asks/" + encodeURIComponent("queue:c0de0101:brisk-loader"), "#/nothing"])("opens %s on Order's tree, with no way to a board", async (at) => {
    window.location.hash = at;
    mount();
    await waitFor(() => expect(document.querySelector(".com-canvas")).toBeTruthy(), { timeout: 4000 });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect([...document.querySelectorAll("a")].filter((a) => a.getAttribute("href")?.includes("asks"))).toEqual([]);
  });

  it("opens an old work order by its address in a sheet over the tree, and closing it leaves the tree", async () => {
    window.location.hash = LOADER;
    mount();
    const sheet = await openLoader();
    expect(within(sheet).getByText("Blocked on the schema review.")).toBeTruthy();
    expect(sheet.querySelector(".zr-sheet-title")!.textContent).toBe("brisk-loader");
    fireEvent.click(within(sheet).getByRole("button", { name: /close/i }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Work order" })).toBeNull());
    expect(document.querySelector(".com-canvas")).toBeTruthy();
  });
});

describe("the order page: a dropped link", () => {
  it("words the link in the shared labels", async () => {
    const core = mount();
    await waitFor(() => expect(document.querySelector(".ord-status")!.textContent).toBe("Live"));
    await act(async () => loseEndpoint(core));
    await waitFor(() => expect(document.querySelector(".ord-status")!.textContent).toBe("Offline"), { timeout: 3000 });
  });

  it("says on the open sheet that the entry is the last known one", async () => {
    window.location.hash = LOADER;
    const core = mount();
    const sheet = await openLoader();
    expect(sheet.querySelector("[data-field=standing]")).toBeNull();
    await act(async () => loseEndpoint(core));
    await waitFor(() => expect(sheet.querySelector("[data-field=standing]")?.textContent).toMatch(/^Offline/), { timeout: 3000 });
    expect(sheet.querySelector(".ord-sheet-body")!.getAttribute("data-standing")).toBe("stale");
    expect(within(sheet).getByText("Amendments (1)")).toBeTruthy();
  });

  it("asks to sign in again with the shared signed-out block, and Retry reconnects", async () => {
    const core = mount();
    await waitFor(() => expect(link()).toBe("live"));
    core.gate.refusing = true;
    await act(async () => core.drop());
    const alert = await screen.findByRole("alert", undefined, { timeout: 3000 });
    expect(alert.className).toBe("fw-signedout");
    expect(within(alert).getByRole("button", { name: "Reload" })).toBeTruthy();
    core.gate.refusing = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(link()).toBe("live"), { timeout: 3000 });
  });
});
