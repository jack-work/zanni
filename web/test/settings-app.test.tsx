import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AriaClient } from "figaro-forms/aria";
import { bootAtom, forkAtom, mintFigaroAtom, newFigaroAtom } from "zanni-react/jotai";
import { App } from "../src/app";
import { mockEndpoint } from "./mock";

const MAIN = "c0ffee01".repeat(4);

let core: ReturnType<typeof mockEndpoint>["core"];
let client: AriaClient;
let store: ReturnType<typeof createStore>;

const row = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const tap = (el: HTMLElement) => act(() => void fireEvent.click(el));
const live = () => waitFor(() => expect(row(".fw").dataset.link).toBe("live"));

beforeEach(async () => {
  localStorage.clear();
  ({ core, client } = mockEndpoint(1));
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
  tap(row(".fw-gear"));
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
    expect(store.get(newFigaroAtom).outfits).toEqual(["opus5-ant"]);
  });
});

describe("the list of chats", () => {
  it("marks who works now, under Today, and nobody else", async () => {
    const lane = "c0ffee02".repeat(4);
    const inner = core as unknown as { arias: Record<string, { row: { state: string } }>; pushForm: (id: string) => void };
    inner.arias[lane]!.row.state = "active";
    inner.pushForm("@recent");
    tap(screen.getByRole("button", { name: "Open controls" }));
    const chat = (id: string) => row("[data-action=chat][data-id=\"" + id + "\"]");
    await waitFor(() => expect(chat(lane)?.querySelector(".zr-pit-row-meta")!.textContent).toMatch(/now$/));
    expect(chat(lane).closest("section")!.querySelector("h3")!.textContent).toBe("Today");
    expect(chat(lane).querySelector(".zr-pit-row-glyph")!.textContent).toMatch(/^[\u2800-\u28ff]$/);
    const others = [...document.querySelectorAll<HTMLElement>("[data-action=chat]")].filter((n) => n.dataset.id !== lane && n.dataset.id !== MAIN);
    expect(others.map((n) => n.querySelector(".zr-pit-row-glyph")!.textContent).join("")).toBe("");
  });
});

describe("the drawer's list", () => {
  const chats = () => [...document.querySelectorAll<HTMLElement>(".zr-pit [data-action=chat]")].map((n) => n.dataset.id);
  const make = async () => {
    let made = "";
    await act(async () => void (made = (await client.connection.call<{ figaro_id: string }>("figaro.create", {})).figaro_id));
    await act(() => new Promise<void>((r) => setTimeout(r, 60)));
    return made;
  };
  const open = async () => {
    tap(screen.getByRole("button", { name: "Open controls" }));
    await waitFor(() => expect(chats().length).toBeGreaterThan(5));
    await act(() => new Promise<void>((r) => setTimeout(r, 60)));
  };
  const shut = async () => {
    act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }));
    await waitFor(() => expect(row(".zr-pit-body")).toBeNull());
  };

  it("holds its rows while it is open, and has what came meanwhile at the very next opening", async () => {
    await open();
    const first = chats();
    const second = await make();
    expect(chats()).toEqual(first);
    await shut();
    await open();
    expect(chats()).toContain(second);
    await shut();
    const third = await make();
    await open();
    expect(chats()).toContain(third);
  });

  it("gives a fork its parent's name and the fork's sign though no list was opened before, and keeps both when the feed follows", async () => {
    const parent = (core as unknown as { arias: Record<string, { row: { mantra: string } }> }).arias[MAIN]!.row.mantra;
    const inner = core as unknown as { holdForm: (id: string, on: boolean) => void };
    inner.holdForm("@recent", true);
    await act(async () => void (await store.set(forkAtom, 0)));
    const mine = () => row('.zr-pit [data-action=chat][data-id="' + window.location.hash.split("/").pop() + '"]');
    await open();
    const says = () => [mine().querySelector(".zr-pit-row-label")!.textContent, mine().querySelectorAll("[aria-label=Fork]").length];
    expect(says()).toEqual([parent, 1]);
    act(() => inner.holdForm("@recent", false));
    await act(() => new Promise<void>((r) => setTimeout(r, 60)));
    expect(says()).toEqual([parent, 1]);
  });

  it.each([
    ["a new chat", (): Promise<unknown> => store.set(mintFigaroAtom, { outfits: [], text: "" })],
    ["a fork", (): Promise<unknown> => store.set(forkAtom, 0)],
  ])("has %s he made before the feed has it, and moves nothing when the feed follows", async (_, his) => {
    await open();
    const before = chats();
    await shut();
    const inner = core as unknown as { pushForm: (id: string) => void; holdForm: (id: string, on: boolean) => void };
    inner.holdForm("@recent", true);
    await act(async () => void (await his()));
    const mine = window.location.hash.split("/").pop()!;
    await open();
    expect(chats()).toEqual([mine, ...before]);
    act(() => inner.holdForm("@recent", false));
    await act(() => new Promise<void>((r) => setTimeout(r, 60)));
    expect(chats()).toEqual([mine, ...before]);
  });
});

describe("the column of a wide screen", () => {
  const size = (width: number) =>
    act(() => {
      window.innerWidth = width;
      window.innerHeight = 800;
      window.dispatchEvent(new Event("resize"));
    });
  const column = () => row(".fw-beside");
  const chats = () => [...document.querySelectorAll<HTMLElement>(".fw-beside [data-action=chat]")].map((n) => n.dataset.id);
  const pause = () => act(() => new Promise<void>((r) => setTimeout(r, 60)));
  const out = (to: Element, pointerType: string) => fireEvent(column(), Object.assign(new MouseEvent("pointerout", { bubbles: true, relatedTarget: to }), { pointerType }));

  afterEach(() => size(800));

  it("takes in at once the chat he makes himself", async () => {
    size(1200);
    await waitFor(() => expect(chats().length).toBeGreaterThan(5));
    await pause();
    const before = chats();
    await act(async () => void (await store.set(mintFigaroAtom, { outfits: [], text: "" })));
    await waitFor(() => expect(chats()).toHaveLength(before.length + 1));
    expect(window.location.hash).toContain(chats().find((id) => !before.includes(id))!);
  });

  it.each([
    ["the mouse leaves it", () => out(row(".fw-status"), "mouse")],
    ["a press falls beside it", () => fireEvent.pointerDown(row(".fw-status"))],
    ["he types in the chat", () => fireEvent.keyDown(row(".zr-input"), { key: "a" })],
    ["the page comes back into view", () => fireEvent(document, new Event("visibilitychange"))],
  ])("lets a new chat in when %s, and at nothing less", async (_, settle) => {
    size(1200);
    await waitFor(() => expect(chats().length).toBeGreaterThan(5));
    const before = chats();
    await act(async () => void (await client.connection.call("figaro.create", {})));
    await pause();
    out(row(".fw-beside .fw-days"), "mouse");
    out(row(".fw-status"), "touch");
    fireEvent.pointerDown(row(".fw-beside .fw-day-name"));
    expect(chats()).toEqual(before);
    act(() => void settle());
    expect(chats()).toHaveLength(before.length + 1);
  });
});

describe("the menu at the chat's name", () => {
  const name = () => row(".fw-status-name");
  const menu = () => row(".fw-menu");

  it("holds what belongs to this chat, and closes on the name, Escape and beside it", async () => {
    tap(name());
    const ids = [...menu().querySelectorAll<HTMLElement>("[data-action]")].map((n) => n.dataset.action);
    expect(ids).toEqual(["tail-fork", "fork-at", "voice", "queue", "models", "effort", "outfits", "state", "place"]);
    tap(name());
    expect(menu()).toBeNull();
    tap(name());
    act(() => void fireEvent.keyDown(document, { key: "Escape" }));
    expect(menu()).toBeNull();
    tap(name());
    tap(row(".fw-menu-scrim"));
    expect(menu()).toBeNull();
  });

  it("says the effort in a line of its own and says why when the gateway keeps it", async () => {
    tap(name());
    const line = (id: string) => menu().querySelector("[data-action=" + id + "] .zr-pit-row-meta")?.textContent;
    await waitFor(() => expect(line("effort")).toBe("high"));
    expect(line("state")).toBeUndefined();
    tap(menu().querySelector<HTMLElement>("[data-action=effort]")!);
    expect(await screen.findByRole("dialog", { name: "Effort" })).toBeTruthy();
    const pick = (e: string) => row("[data-action=effort-pick][data-id=" + e + "]");
    await waitFor(() => expect(pick("high")?.getAttribute("aria-current")).toBe("true"));
    tap(pick("low"));
    expect(await screen.findByText(/^system.thinking_effort is read-only here: .*reserved/)).toBeTruthy();
    expect(pick("high").getAttribute("aria-current")).toBe("true");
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
