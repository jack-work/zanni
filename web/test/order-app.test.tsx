import { readFileSync } from "node:fs";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import type { Dial } from "figaro-forms";
import { AriaClient } from "figaro-forms/aria";
import { App } from "../src/order/app";
import { BOSS } from "../src/order/board";
import { orderClientAtom } from "../src/order/state";
import { mock } from "./mock";

type Role = { id: string; name: string; form: { queue?: Record<string, Record<string, unknown>> } & Record<string, unknown> };
const fixture = JSON.parse(readFileSync("test/fixtures/order-queues.json", "utf8")) as { roles: Role[]; topology: Record<string, string> };
const byName = (name: string): Role => fixture.roles.find((r) => r.name === name)!;
const widgetWork = byName("Widget Work");
const CROWN = "@c0de0001c0de0001c0de0001c0de0001";
const hash = (...parts: string[]): string => "#/" + parts.map(encodeURIComponent).join("/");

function mount(o: { roles?: Role[]; topology?: Record<string, string>; denied?: Record<string, string> } = {}) {
  const core = (mock as unknown as { create(o: object): any }).create({ step: 1, roles: o.roles ?? fixture.roles, topology: o.topology ?? fixture.topology, denied: o.denied ?? {} });
  const gate = { down: false, refusing: false };
  const dial: Dial = (events) => {
    if (gate.down) return Promise.reject(new Error("the door is down"));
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

const loseDoor = (core: ReturnType<typeof mount>): void => {
  core.gate.down = true;
  core.drop();
};

const LOADER = hash(CROWN, widgetWork.id, "brisk-loader");
const link = (): string | null => document.querySelector(".ord-status")!.getAttribute("data-link");
const loaderAsks = (): Role[] =>
  fixture.roles.map((r) => (r.name === "Widget Work" ? { ...r, form: { ...r.form, queue: { ...r.form.queue!, "brisk-loader": { ...r.form.queue!["brisk-loader"], attention: BOSS } } } } : r));
const asks = async (): Promise<void> => void (await waitFor(() => expect(document.querySelectorAll(".ord-ask").length).toBeGreaterThan(0), { timeout: 3000 }));
const sheet = (): HTMLElement => screen.getByRole("dialog", { name: "Work order" });
const openLoader = async (): Promise<HTMLElement> => {
  await waitFor(() => expect(within(sheet()).getByText("Amendments (1)")).toBeTruthy(), { timeout: 3000 });
  return sheet();
};

afterEach(() => {
  window.location.hash = "";
});

describe("the order page: home is the asks board", () => {
  it("opens on the asks board, with no graph and no work orders page", async () => {
    mount({ roles: loaderAsks() });
    await asks();
    expect(document.querySelector('[data-field="asks"]')).not.toBeNull();
    expect(document.querySelector("[data-node], [data-field=graph], svg.og-svg")).toBeNull();
    expect(screen.queryByRole("link", { name: "Work orders" })).toBeNull();
    expect(screen.getByRole("link", { name: /^Asks/ }).getAttribute("aria-current")).toBe("page");
    expect(document.title).toBe("Asks");
  });

  it("opens an entry from its ask in a sheet over the board, and closing it leaves the board", async () => {
    mount({ roles: loaderAsks() });
    await asks();
    const row = document.querySelector<HTMLElement>('.ord-ask[data-ask$=":brisk-loader"]')!;
    fireEvent.click(row.querySelector(".ord-ask-head")!);
    const to = await within(row).findByRole("link", { name: /brisk-loader$/ });
    expect(to.getAttribute("href")).toBe(LOADER);
    await act(async () => {
      window.location.hash = LOADER;
    });
    const sheet = await openLoader();
    expect(within(sheet).getByText("Blocked on the schema review.")).toBeTruthy();
    expect(window.location.hash).toBe(LOADER);
    expect(sheet.querySelector(".zr-sheet-title")!.textContent).toBe("brisk-loader");
    fireEvent.click(within(sheet).getByRole("button", { name: /close/i }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Work order" })).toBeNull());
    expect(document.querySelectorAll(".ord-ask").length).toBeGreaterThan(0);
  });
});

describe("the order page: a dropped link", () => {
  it("words the link in the shared labels", async () => {
    const core = mount({ roles: loaderAsks() });
    await asks();
    expect(document.querySelector(".ord-status")!.textContent).toBe("Live");
    await act(async () => loseDoor(core));
    await waitFor(() => expect(document.querySelector(".ord-status")!.textContent).toBe("Offline"), { timeout: 3000 });
  });

  it("says on the open sheet that the entry is the last known one", async () => {
    window.location.hash = LOADER;
    const core = mount();
    const sheet = await openLoader();
    expect(sheet.querySelector("[data-field=standing]")).toBeNull();
    await act(async () => loseDoor(core));
    await waitFor(() => expect(sheet.querySelector("[data-field=standing]")?.textContent).toMatch(/^Offline/), { timeout: 3000 });
    expect(sheet.querySelector(".ord-sheet-body")!.getAttribute("data-standing")).toBe("stale");
    expect(within(sheet).getByText("Amendments (1)")).toBeTruthy();
  });

  it("asks to sign in again with the shared signed-out block, and Retry reconnects", async () => {
    const core = mount({ roles: loaderAsks() });
    await asks();
    core.gate.refusing = true;
    await act(async () => core.drop());
    const alert = await screen.findByRole("alert", undefined, { timeout: 3000 });
    expect(alert.className).toBe("fw-signedout");
    expect(link()).toBe("signedout");
    expect(within(alert).getByRole("button", { name: "Reload" })).toBeTruthy();
    core.gate.refusing = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(link()).toBe("live"), { timeout: 3000 });
    await asks();
  });

  it("says a closed link is closed, not reading, when nothing was ever read", async () => {
    const core = mount();
    core.gate.down = true;
    core.client.close();
    await screen.findByText("The connection is closed.", undefined, { timeout: 3000 });
    expect(screen.queryByText(/Reading the forms/)).toBeNull();
  });
});

describe("the order page: fields the contract does not name", () => {
  it("shows an unknown entry field as escaped key and value rows, never as raw JSON", async () => {
    const hostile = fixture.roles.map((r) => {
      if (r.name !== "Widget Work") return r;
      const queue = { ...r.form.queue! };
      const id = Object.keys(queue).find((k) => queue[k]!.title === "Catalogue loader")!;
      queue[id] = { ...queue[id]!, scratch: { note: "<img src=x onerror=\"window.__pwned=1\">", steps: ["one", { deep: { deeper: { deepest: true } } }], empty: {} }, flag: false };
      return { ...r, form: { ...r.form, queue } };
    });
    window.location.hash = LOADER;
    mount({ roles: hostile as Role[] });
    const sheet = await openLoader();
    const row = (name: string): string | null | undefined => sheet.querySelector(`[data-field="${name}"] dd`)?.textContent;
    expect(row("scratch.note")).toBe("<img src=x onerror=\"window.__pwned=1\">");
    expect(row("scratch.steps.0")).toBe("one");
    expect(row("scratch.steps.1.deep")).toBe("1 keys");
    expect(row("scratch.empty")).toBe("{}");
    expect(row("flag")).toBe("false");
    expect(sheet.querySelector("pre, img")).toBeNull();
    expect(sheet.textContent).not.toContain('{"');
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });
});

describe("the order page: an entry's source", () => {
  it("links a github short reference, in a new tab that keeps the page private", async () => {
    const withSource = fixture.roles.map((r) => {
      if (r.name !== "Widget Work") return r;
      const queue = { ...r.form.queue! };
      const id = Object.keys(queue).find((k) => queue[k]!.title === "Catalogue loader")!;
      queue[id] = { ...queue[id]!, source: "github:jack-work/zanni#12" };
      return { ...r, form: { ...r.form, queue } };
    });
    window.location.hash = LOADER;
    mount({ roles: withSource as Role[] });
    const sheet = await openLoader();
    const a = within(sheet).getByRole("link", { name: "github:jack-work/zanni#12" });
    expect(a.getAttribute("href")).toBe("https://github.com/jack-work/zanni/issues/12");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
  });
});

describe("the order page: which forms the address may open", () => {
  const loaded = (core: ReturnType<typeof mount>, id: string): boolean => core.calls.some((c: { method: string; params: Record<string, unknown> }) => c.method === "figaro.form" && c.params.figaro_id === id);

  it("says an entry of a queue form of another command is not in this command, and never reads it", async () => {
    window.location.hash = hash(CROWN, "@c0de0106", "anything");
    const core = mount();
    await screen.findByText("This form is not in this command.", undefined, { timeout: 3000 });
    expect(screen.queryByText("This entry has left the live queue.")).toBeNull();
    expect(loaded(core, "@c0de0106")).toBe(false);
  });

  it("says the same of any form id typed into the address, and never reads it", async () => {
    window.location.hash = hash(CROWN, "@7e1a0099", "anything");
    const core = mount();
    await screen.findByText("This form is not in this command.", undefined, { timeout: 3000 });
    expect(loaded(core, "@7e1a0099")).toBe(false);
  });

  it("still opens an entry of a queue form in this command", async () => {
    window.location.hash = hash(CROWN, "@c0de0101", "clear-lens");
    mount();
    await screen.findByRole("dialog", { name: "Work order" }, { timeout: 3000 });
    await waitFor(() => expect(document.querySelector('.ord-detail[data-entry="clear-lens"]')).not.toBeNull(), { timeout: 3000 });
    expect(screen.queryByText(/not in this command/)).toBeNull();
  });
});

describe("the order page: the asks board", () => {
  it("finds asks by their words and says how many match", async () => {
    const roles = structuredClone(fixture.roles);
    roles.find((r) => r.name === "Crown")!.form.comms = { pending: { "widget-keys": "Rotate the widget keys.", "zanni-pick": "Pick A or B for the gallery.", undated: "Say yes or no." } };
    window.location.hash = "#/asks";
    mount({ roles });
    await waitFor(() => expect(document.querySelectorAll(".ord-ask")).toHaveLength(3), { timeout: 3000 });
    const box = screen.getByRole("searchbox", { name: "Find on this page" });
    fireEvent.change(box, { target: { value: "widget" } });
    expect([...document.querySelectorAll(".ord-ask")].map((a) => a.getAttribute("data-ask"))).toEqual(["pending:c0de0001c0de0001c0de0001c0de0001:widget-keys"]);
    expect(document.querySelector('[data-field="found"]')!.textContent).toBe("1 match");
    fireEvent.change(box, { target: { value: "nothing like this" } });
    expect(document.querySelector('[data-field="no-match"]')!.textContent).toBe("No ask matches.");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(document.querySelectorAll(".ord-ask")).toHaveLength(3);
    expect(document.querySelector('[data-field="found"]')!.textContent).toBe("");
  });

  it("says an age read from the ask's text is approximate in words and a dashed box, not a tilde", async () => {
    const roles = structuredClone(fixture.roles);
    roles.find((r) => r.name === "Crown")!.form.comms = { pending: { "widget-keys": "Rotate the widget keys. Asked 11-18 09:xx.", undated: "Say yes or no." } };
    window.location.hash = "#/asks";
    mount({ roles });
    await waitFor(() => expect(document.querySelectorAll(".ord-ask")).toHaveLength(2), { timeout: 3000 });
    const age = (key: string) => document.querySelector(`.ord-ask[data-ask$=":${key}"] [data-field=age]`)!;
    expect(age("widget-keys").getAttribute("data-approx")).toBe("true");
    expect(age("widget-keys").textContent).toMatch(/^about \d+d$/);
    expect(age("widget-keys").querySelector(".ord-vh")!.textContent).toBe("about ");
    expect(age("undated").textContent).toBe("?");
    expect(age("undated").hasAttribute("data-approx")).toBe(false);
  });

  it("links an ask's queue entry under the central command, not under the board's address", async () => {
    window.location.hash = "#/asks/" + encodeURIComponent("queue:" + widgetWork.id.slice(1) + ":brisk-loader");
    mount({ roles: loaderAsks() });
    await waitFor(() => expect(document.querySelector('.ord-ask[data-ask$=":brisk-loader"] .ord-ask-where a')?.getAttribute("href")).toBe(LOADER), { timeout: 3000 });
  });

  it("says a deep-linked ask is no longer open, and not before the forms are read", async () => {
    window.location.hash = "#/asks/" + encodeURIComponent("pending:c0de0001:long-closed");
    mount();
    await waitFor(() => expect(document.querySelector('[data-field="gone"]')?.textContent).toBe("That ask is no longer open."), { timeout: 3000 });
    expect(document.querySelector('[data-field="standing"]')).toBeNull();
  });
});
