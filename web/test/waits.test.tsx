import { createRequire } from "node:module";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { lazy } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Dial } from "figaro-forms";
import { AriaClient } from "figaro-forms/aria";
import { bootAtom } from "zanni-react/jotai";
import { App } from "../src/app";
import OrderCount from "../src/order-count";
import { mock, type MockCore } from "./mock";

interface StandIn {
  readonly person: string;
  readonly roles: unknown;
  readonly forms: Record<string, unknown>;
  readonly list: string;
  idOf(n: number): string;
  formOf(n: number): string;
  ask(core: MockCore, n: number): void;
  close(core: MockCore, id: string, late?: number): void;
  answer(core: MockCore, said: object): [number, string];
}

const { standIn } = createRequire(import.meta.url)("../../test/waits-stand-in.js") as { standIn(count: number): StandIn };

const MAIN = "c0ffee01".repeat(4);
const LANE = "c0ffee02".repeat(4);

let core: MockCore & { dropForm(id: string): void };
let client: AriaClient;
let ground: StandIn;
let post: ReturnType<typeof vi.fn>;

const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const row = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const lines = () => [...document.querySelectorAll<HTMLElement>("[data-action=question]")].map((n) => [n.querySelector(".zr-pit-row-label")!.textContent, n.querySelector(".zr-pit-row-sub")!.textContent]);
const titles = () => lines().map(([title]) => title);
const sheet = () => screen.queryByRole("dialog", { name: "A question for you" });
const tap = (el: HTMLElement) => act(() => void fireEvent.click(el));

async function page(count = 2, named = true, slow = 0) {
  ground = standIn(count);
  core = mock.create({ step: 1, roles: ground.roles, forms: ground.forms } as Parameters<typeof mock.create>[0]) as typeof core;
  post = vi.fn(async (_url: string, req: { body: string }) => {
    const [status, said] = ground.answer(core, JSON.parse(req.body) as object);
    return new Response(JSON.stringify({ said }), { status });
  });
  vi.stubGlobal("fetch", post);
  const dial: Dial = (events) => core.dial({ ...events, message: (frame) => void setTimeout(() => events.message(frame), slow) });
  client = new AriaClient({ dial: slow ? dial : core.dial, retryMinMs: 20, retryMaxMs: 40 });
  window.location.hash = "#/home/" + MAIN;
  const store = createStore();
  store.set(bootAtom, {
    stores: { home: client },
    store: "home",
    audioUrl: "",
    sttUrl: "",
    mark: "",
    order: { Count: OrderCount, placeOf: (aria) => "#/order/" + aria },
    ...(named && { waits: { person: ground.person, answerUrl: "answer", Keep: lazy(() => import("../src/waits/keep")) } }),
  });
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
  await waitFor(() => expect(row(".fw").dataset.link).toBe("live"), { timeout: 5000 });
  if (!slow) await wait(150);
}

const open = async () => {
  tap(screen.getByRole("button", { name: "Open controls" }));
  await waitFor(() => expect(document.querySelectorAll("[data-action=chat]").length).toBeGreaterThan(5));
};
const shut = async () => {
  act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }));
  await waitFor(() => expect(row(".zr-pit-body")).toBeNull());
};

afterEach(() => {
  client.close();
  window.location.hash = "";
  vi.unstubAllGlobals();
});

describe("Waits for you", () => {
  it("stands over the days, the newest first, with who asks", async () => {
    await page();
    await open();
    expect(lines()).toEqual([
      ["Which colour shall the door have?", "Paint the mill asks"],
      ["Sell the old stone or keep it?", "Mill Lead asks"],
    ]);
    expect(row(".fw-days .fw-day-name").textContent).toBe("Waits for you");
    expect(row(".fw-order-count")).toBeNull();
  });

  it("is not there when nothing waits, and asks for nothing on a host that names nobody", async () => {
    await page(0);
    await open();
    expect(screen.queryByText("Waits for you")).toBeNull();
    client.close();
    document.body.innerHTML = "";
    await page(2, false);
    await open();
    expect(screen.queryByText("Waits for you")).toBeNull();
    expect(core.calls.some((c) => c.params.figaro_id === ground.list)).toBe(false);
  });

  it.each([120, 400])("has the questions also when the drawer is pulled at once and each answer takes %i ms", async (slow) => {
    await page(2, true, slow);
    tap(screen.getByRole("button", { name: "Open controls" }));
    await waitFor(() => expect(titles()).toHaveLength(2), { timeout: 5000 });
    expect(row(".fw-days .fw-day-name").textContent).toBe("Waits for you");
    const chat = row("[data-action=chat]");
    const seen = new Set<string>();
    const look = () => seen.add(JSON.stringify([titles(), chat.isConnected, [...document.querySelectorAll("[data-action=question] .zr-pit-row-meta")].some((n) => n.textContent === "closed")]));
    look();
    const watch = new MutationObserver(look);
    watch.observe(document.body, { subtree: true, childList: true, characterData: true });
    const unbatched = (ms: number) => new Promise((r) => setTimeout(r, ms));
    ground.ask(core, 2);
    await unbatched(1000);
    core.drop();
    await unbatched(3000);
    watch.disconnect();
    expect([...seen]).toHaveLength(1);
  }, 20_000);

  it("shows three, and the rest at a tap", async () => {
    await page(5);
    await open();
    expect(titles()).toHaveLength(3);
    tap(row("[data-action=questions-more]"));
    expect(titles()).toHaveLength(5);
  });

  it("says of a question from yesterday that it is, for no day stands over it", async () => {
    await page(3);
    await open();
    const min = 60 * 26;
    const day = new Date(Date.now() - min * 60_000).getDate();
    const said = row(`[data-action=question][data-id="${ground.idOf(2)}"] .zr-pit-row-meta`).textContent;
    expect(said === "yesterday").toBe(day === new Date(Date.now() - 24 * 3_600_000).getDate());
  });

  it("keeps all of them in sight beside the chat while he goes through them one by one", async () => {
    window.innerWidth = 1200;
    window.innerHeight = 800;
    window.dispatchEvent(new Event("resize"));
    await page(5);
    await waitFor(() => expect(titles()).toHaveLength(3));
    tap(row("[data-action=questions-more]"));
    tap(row(`[data-action=question][data-id="${ground.idOf(3)}"]`));
    await waitFor(() => expect(sheet()?.querySelector("textarea")).toBeTruthy());
    fireEvent.pointerDown(sheet()!);
    act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }));
    await waitFor(() => expect(sheet()).toBeNull());
    expect(titles()).toHaveLength(5);
    window.innerWidth = 800;
  });

  it("moves no line while the drawer is open: a new question waits for the next opening, one closed elsewhere says so", async () => {
    await page();
    await open();
    const before = titles();
    act(() => ground.ask(core, 2));
    act(() => ground.close(core, ground.idOf(0), 0));
    await wait(80);
    expect(titles()).toEqual(before);
    expect(row(`[data-action=question][data-id="${ground.idOf(0)}"] .zr-pit-row-meta`).textContent).toBe("closed");
    await shut();
    await open();
    expect(titles()).toEqual(["Which colour shall the door have?", expect.stringMatching(/^May the mill/)]);
  });

  it("opens a question with its answers, sends one, says so, and the line leaves at once", async () => {
    await page();
    await open();
    tap(row(`[data-action=question][data-id="${ground.idOf(0)}"]`));
    await waitFor(() => expect(sheet()?.textContent).toContain("The buyer is waiting."));
    expect(sheet()!.textContent).toContain("Mill Lead asks");
    const ways = [...sheet()!.querySelectorAll<HTMLAnchorElement>(".wait-ways a")].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(ways).toEqual([
      ["The chat of Mill Lead", "#/home/" + MAIN],
      ["The chat it is about", "#/home/" + LANE],
      ["Its place in Order", "#/order/local/all/" + ground.idOf(0) + "/focus/open"],
    ]);
    tap(screen.getByRole("button", { name: "keep" }));
    fireEvent.change(sheet()!.querySelector("textarea")!, { target: { value: "for the garden" } });
    tap(screen.getByRole("button", { name: "Answer: keep" }));
    await waitFor(() => expect(sheet()!.textContent).toContain("Written, Mill Lead knows."));
    expect(JSON.parse(post.mock.calls[0]![1].body as string)).toEqual({ issue: ground.formOf(0) + "#" + ground.idOf(0), title: "Sell the old stone or keep it?", option: "keep", text: "for the garden" });
    expect(titles()).toEqual(["Which colour shall the door have?"]);
    await wait(400);
    expect(titles()).toEqual(["Which colour shall the door have?"]);
  });

  it("says when it was answered meanwhile, and keeps his words", async () => {
    await page();
    await open();
    tap(row(`[data-action=question][data-id="${ground.idOf(1)}"]`));
    await waitFor(() => expect(sheet()?.querySelector("textarea")).toBeTruthy());
    fireEvent.change(sheet()!.querySelector("textarea")!, { target: { value: "green" } });
    act(() => ground.close(core, ground.idOf(1)));
    await waitFor(() => expect(sheet()!.textContent).toContain("Your answer was not sent: green"));
    expect(post).not.toHaveBeenCalled();
  });

  it("says that a question can not be read when its issue is gone", async () => {
    await page();
    await open();
    delete ground.forms[ground.formOf(1)];
    act(() => core.dropForm(ground.formOf(1)));
    tap(row(`[data-action=question][data-id="${ground.idOf(1)}"]`));
    await waitFor(() => expect(sheet()?.textContent).toMatch(/can not be read|not shown in full/i));
  });
});
