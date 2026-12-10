import { readFileSync } from "node:fs";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AriaClient } from "figaro-forms/aria";
import { App } from "../src/order/app";
import { orderClientAtom } from "../src/order/state";
import { mock } from "./mock";

type Entries = Record<string, Record<string, unknown> | null>;
type Role = { id: string; name: string; form: { queue?: Record<string, Record<string, unknown>> } & Record<string, unknown> };

interface Expect {
  title?: string;
  note?: string;
  fields?: Record<string, string>;
  texts?: Record<string, string[]>;
  hrefs?: Record<string, string[]>;
  attrs?: Record<string, Record<string, string>>;
  none?: string[];
  unread?: string[];
}

interface Row {
  name: string;
  address: [string, string, string];
  entries?: Entries;
  steps: { set?: Entries; click?: string; expect: Expect }[];
}

const queues = JSON.parse(readFileSync("test/fixtures/order-queues.json", "utf8")) as { roles: Role[]; topology: Record<string, string> };
const { now, rows } = JSON.parse(readFileSync("test/fixtures/order-sheet.json", "utf8")) as { now: string; rows: Row[] };
const WIDGET = "@c0de0101";

function patched(form: Role["form"], entries: Entries = {}): Role["form"] {
  const queue = { ...form.queue! };
  for (const [id, change] of Object.entries(entries)) {
    if (change === null) delete queue[id];
    else queue[id] = { ...(queue[id] ?? { id, kind: "work", state: "posted" }), ...change };
  }
  return { ...form, queue };
}

const sheet = (): HTMLElement => screen.getByRole("dialog", { name: "Work order" });
const all = (sel: string): Element[] => [...sheet().querySelectorAll(sel)];

function check(e: Expect, core: { calls: { method: string; params: Record<string, unknown> }[] }): void {
  const s = sheet();
  if (e.title !== undefined) expect(s.querySelector(".ord-detail-title")?.textContent).toBe(e.title);
  if (e.note !== undefined) expect(s.textContent).toContain(e.note);
  for (const [name, text] of Object.entries(e.fields ?? {})) expect(s.querySelector(`[data-field="${name}"] dd`)?.textContent, name).toContain(text);
  for (const [sel, texts] of Object.entries(e.texts ?? {})) expect(all(sel).map((n) => n.textContent), sel).toEqual(texts);
  for (const [sel, hrefs] of Object.entries(e.hrefs ?? {})) expect(all(sel).map((n) => n.getAttribute("href")), sel).toEqual(hrefs);
  for (const [sel, attrs] of Object.entries(e.attrs ?? {})) for (const [k, v] of Object.entries(attrs)) expect(s.querySelector(sel)?.getAttribute(k), sel + " " + k).toBe(v);
  for (const sel of e.none ?? []) expect(all(sel), sel).toHaveLength(0);
  for (const id of e.unread ?? []) expect(core.calls.some((c) => c.method === "figaro.form" && c.params.figaro_id === id), id).toBe(false);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(now));
});

afterEach(() => {
  vi.useRealTimers();
  window.location.hash = "";
});

describe("the entry sheet", () => {
  it.each(rows)("$name", async ({ address, entries, steps }) => {
    const widget = queues.roles.find((r) => r.id === WIDGET)!;
    const roles = queues.roles.map((r) => (r === widget ? { ...r, form: patched(r.form, entries) } : r));
    const core = (mock as unknown as { create(o: object): any }).create({ step: 1, roles, topology: queues.topology });
    const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
    const store = createStore();
    store.set(orderClientAtom, client);
    window.location.hash = "#/" + address.map(encodeURIComponent).join("/");
    render(
      <Provider store={store}>
        <App />
      </Provider>,
    );
    let form = roles.find((r) => r.id === WIDGET)!.form;
    for (const step of steps) {
      if (step.set) {
        form = patched(form, step.set);
        const next = form;
        await act(async () => core.setRole(WIDGET, next));
      }
      if (step.click) {
        const target = await waitFor(() => all(step.click!)[0]!, { timeout: 3000 });
        fireEvent.click(target);
      }
      await waitFor(() => check(step.expect, core), { timeout: 3000 });
    }
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
    client.close();
  });
});
