import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { AriaClient } from "figaro-forms/aria";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bootAtom } from "zanni-react/jotai";
import { App } from "../src/app";
import { wordsOf } from "../src/host";
import { mock } from "./mock";

type Drawn = { onHang?: (id: string, under: string) => void; mayHang?: (id: string, under: string) => boolean; onPlace: (id: string, at: { x: number; y: number }) => void };
let drawn: Drawn | undefined;
vi.mock("zanni-react", async (load) => ({
  ...(await load<object>()),
  TreePicture: (props: Drawn) => {
    drawn = props;
    return null;
  },
}));

const form = (n: number) => "@7e1a" + String(n).padStart(28, "0");
const [SEAT, INDEX, ASKED, DUG] = [1, 2, 3, 4].map(form) as [string, string, string, string];
const issue = (id: string, title: string, type: string, more: object = {}) => ({ id, title, type, state: "NEW", priority: "NEXT", ...more });
const forms = {
  [ASKED]: { august: issue("q", "Which wheel", "QUESTION", { options: { a: "Wide", b: "Narrow" } }) },
  [DUG]: { august: issue("w", "Dig", "WORK") },
};
const entry = (at: string, title: string, type: string) => ({ form: at, title, type, state: "NEW", priority: "NEXT", asked_at: "2026-01-05T08:00:00Z" });
const roles = [
  { id: SEAT, name: "Miller", target: "gone1", form: { "role-name": "Miller", chartered: { root: SEAT, seat: "root" } } },
  { id: INDEX, name: "august index Miller", target: "", form: { august_index: { spec: 1, owner: { form: SEAT, name: "Miller" }, issues: { q: entry(ASKED, "Which wheel", "QUESTION"), w: entry(DUG, "Dig", "WORK") } } } },
];

const SENT_WITHIN_MS = 3000;
const HOST = { "data-answer": "answer", "data-place": "place", "data-move": "move" };

async function visit(words: Record<string, string>, hash: string) {
  const sent: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => (sent.push(url), new Response("{}")));
  const host = document.createElement("div");
  host.id = "app";
  for (const [name, said] of Object.entries(words)) host.setAttribute(name, said);
  document.body.append(host);
  window.location.hash = hash;
  const core = (mock as unknown as { create(o: object): any }).create({ step: 1, forms, roles });
  const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
  const store = createStore();
  store.set(bootAtom, { stores: { local: client }, store: "local", audioUrl: "", sttUrl: "", mark: "", ...(wordsOf(host).order && { order: { Count: () => null, placeOf: (aria: string) => "#/order/local/all/" + aria } }) });
  render(<Provider store={store}><App /></Provider>, { container: host });
  if (wordsOf(host).order) await waitFor(() => expect(host.textContent).toContain("question waits"), { timeout: 4000 });
  return { host, sent };
}

const QUESTION = "#/order/local/all/q/tree/open";
const dragOnto = () => act(() => drawn!.onHang?.("w", "q"));

afterEach(() => {
  cleanup();
  document.getElementById("app")?.remove();
  window.location.hash = "";
  localStorage.clear();
  drawn = undefined;
  vi.unstubAllGlobals();
});

describe("Order in fig, on a host that names", () => {
  it("nothing: no answer, no new parent, and a dragged card stays on this device", async () => {
    const { host, sent } = await visit({}, QUESTION);
    await waitFor(() => expect(host.textContent).toContain("Which wheeltype"), { timeout: 4000 });
    expect(host.textContent).not.toContain("Your answer");
    expect(drawn!.mayHang).toBeUndefined();
    dragOnto();
    expect(host.querySelector(".com-hang")).toBeNull();
    act(() => drawn!.onPlace(SEAT, { x: 40, y: 40 }));
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await new Promise((done) => setTimeout(done, SENT_WITHIN_MS));
    expect(sent).toEqual([]);
  });

  it("all three: the same steps answer, hang and send", async () => {
    const { host, sent } = await visit(HOST, QUESTION);
    await waitFor(() => expect(host.textContent).toContain("Your answer"), { timeout: 4000 });
    dragOnto();
    expect(host.querySelector(".com-hang")).toBeTruthy();
    act(() => drawn!.onPlace(SEAT, { x: 40, y: 40 }));
    await waitFor(() => expect(sent).toEqual(["place"]), { timeout: SENT_WITHIN_MS });
  });

  it.each(["#/order", "#/order/repo", QUESTION])("no repositories: %s has no way to them and says nothing of them", async (hash) => {
    const { host } = await visit({}, hash);
    expect(host.textContent).not.toMatch(/repositor/i);
    expect([...host.querySelectorAll("a")].map((a) => a.getAttribute("href")).filter((to) => to?.includes("repo"))).toEqual([]);
  });

  it("order off: its address leads to the chat, and nothing of it is drawn", async () => {
    const { host } = await visit({ "data-order": "off" }, QUESTION);
    await waitFor(() => expect(window.location.hash).toBe("#/"));
    expect(host.querySelector(".zr-stage")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Open controls" }));
    await waitFor(() => expect(host.querySelector("[data-action=tree]")).toBeTruthy());
    expect(host.querySelector("[data-action=order], .fw-status-order")).toBeNull();
  });

  it.each(["index.html", "order/index.html"])("only what the host adds: %s itself names no way to write and no repositories", (page) => {
    expect(readFileSync(page, "utf8")).not.toMatch(/data-(answer|place|move|repo)=/);
  });
});
