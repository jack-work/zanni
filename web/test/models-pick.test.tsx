import { readFileSync } from "node:fs";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { StrictMode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { AriaClient } from "figaro-forms/aria";
import { App } from "../src/app";
import { bootAtom } from "zanni-react/jotai";
import { mock, type MockCore } from "./mock";

interface Row {
  name: string;
  endpoint?: { refuse?: string; hold?: boolean; drop?: boolean; callTimeoutMs?: number; as?: { via: string; principal: string; box?: string; providers?: string[] }; owners?: string[] };
  open?: string[];
  link?: "down";
  strict?: boolean;
  then?: { attend: string };
  tap: string;
  action: "confirm" | "held" | "cancel" | "none" | "absent";
  expect: { offered: boolean; question?: string; bar?: string; calls: Record<string, string>[]; said?: string; asking?: string; expanded?: boolean; worn: string; after?: { said: null; worn: string } };
}

const fixture = JSON.parse(readFileSync("test/fixtures/models-pick.json", "utf8")) as { aria: string; worn: { provider: string; model: string }; catalog: Record<string, unknown>; rows: Row[] };

let core: MockCore;
let client: AriaClient;

async function attend(endpoint: Row["endpoint"], strict = false) {
  const { callTimeoutMs, ...pick } = endpoint ?? {};
  core = mock.create({ step: 1, pageBytes: 3000, forms: { "@models": fixture.catalog }, system: fixture.worn, ...(endpoint ? { pick } : {}) });
  expect(core.ids.main).toBe(fixture.aria);
  client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40, ...(callTimeoutMs ? { callTimeoutMs } : {}) });
  window.location.hash = "#/home/" + core.ids.main;
  const store = createStore();
  store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "" });
  const app = (
    <Provider store={store}>
      <App />
    </Provider>
  );
  render(strict ? <StrictMode>{app}</StrictMode> : app);
  await waitFor(() => expect(document.querySelector(".fw")!.getAttribute("data-link")).toBe("live"));
  await waitFor(() => expect(document.querySelector(".fw-status-handle")).toBeTruthy());
}

const box = () => document.querySelector<HTMLTextAreaElement>("textarea.zr-input")!;
const run = async (line: string) => {
  fireEvent.change(box(), { target: { value: ":" } });
  fireEvent.change(box(), { target: { value: line } });
  await act(async () => {
    fireEvent.keyDown(box(), { key: "Enter" });
  });
};
const pit = () => document.querySelector<HTMLElement>(".zr-pit")!;
const row = (id: string) => pit().querySelector<HTMLElement>(`.zr-pit-row[data-id="${CSS.escape(id)}"]`);
const bar = (id: string) => row(id)?.parentElement?.querySelector<HTMLElement>(".fw-model-pick") ?? null;
const picks = () => core.calls.filter((c) => c.method === "figaro.models.pick").map((c) => c.params);
const worn = () => [...pit().querySelectorAll<HTMLElement>(".fw-model-row[aria-current='true']")].map((r) => r.dataset.id);

afterEach(() => {
  client?.close();
  window.location.hash = "";
  window.localStorage.clear();
});

describe("picking a model from the models view", () => {
  for (const r of fixture.rows) {
    it(r.name, async () => {
      await attend(r.endpoint, r.strict);
      await run("models");
      await waitFor(() => expect(row(fixture.worn.provider + ":" + fixture.worn.model)).toBeTruthy());
      for (const p of r.open ?? []) {
        if (p === fixture.worn.provider) continue;
        fireEvent.click(row(p)!);
      }
      if (r.link === "down") {
        act(() => void core.cut());
        await waitFor(() => expect(document.querySelector(".fw")!.getAttribute("data-link")).not.toBe("live"));
      }
      if (r.action === "absent") {
        expect(row(r.tap)).toBeNull();
      } else {
        await act(async () => {
          fireEvent.click(row(r.tap)!);
        });
        const shown = bar(r.tap)!;
        expect(shown.dataset.offered).toBe(String(r.expect.offered));
        expect(shown.querySelector(".fw-model-use") !== null).toBe(r.expect.offered);
        if (r.expect.question) expect(shown.querySelector(".fw-model-pick-question")!.textContent).toBe(r.expect.question);
        if (r.expect.bar) expect(shown.textContent).toBe(r.expect.bar);
        if (r.action === "confirm") {
          await act(async () => {
            fireEvent.click(shown.querySelector(".fw-model-use")!);
          });
          await waitFor(() => expect(bar(r.tap)!.textContent).toBe(r.expect.said));
          expect(bar(r.tap)!.getAttribute("role")).toBe("status");
        }
        if (r.action === "held") {
          await act(async () => {
            fireEvent.click(shown.querySelector(".fw-model-use")!);
          });
          const held = bar(r.tap)!;
          expect(held.querySelector(".fw-model-use")!.textContent).toBe(r.expect.asking);
          expect((held.querySelector(".fw-model-use") as HTMLButtonElement).disabled).toBe(true);
          expect((held.querySelector(".fw-model-cancel") as HTMLButtonElement).disabled).toBe(true);
          await act(async () => {
            fireEvent.click(held.querySelector(".fw-model-use")!);
            fireEvent.click(row(r.tap)!);
            fireEvent.click(row(fixture.worn.provider + ":" + fixture.worn.model)!);
          });
          expect(bar(r.tap)!.querySelector(".fw-model-use")!.textContent).toBe(r.expect.asking);
        }
        if (r.action === "cancel") {
          await act(async () => {
            fireEvent.click(shown.querySelector(".fw-model-cancel")!);
          });
        }
      }
      if (r.expect.expanded !== undefined) expect(row(r.tap)!.getAttribute("aria-expanded")).toBe(String(r.expect.expanded));
      await waitFor(() => expect(worn()).toEqual([r.expect.worn]));
      await new Promise((ok) => setTimeout(ok, 30));
      expect(picks()).toEqual(r.expect.calls);
      if (r.then) {
        act(() => {
          window.location.hash = "#/home/" + r.then!.attend;
        });
        await waitFor(() => expect(document.querySelector(".fw-pit-fact[data-key='system.model'] dd")?.textContent).toBe(r.expect.after!.worn.split(":")[1]));
        expect(document.querySelector(".fw-model-said")).toBeNull();
      }
    });
  }
});

interface EndpointRow {
  name: string;
  options?: Record<string, unknown>;
  params: Record<string, string>;
  expect: { result?: Record<string, string>; error?: string };
}

describe("the mock endpoint answers a pick as the daemon does", () => {
  const rows = (fixture as unknown as { endpoint: EndpointRow[]; forms: Record<string, unknown> }).endpoint;
  const forms = (fixture as unknown as { forms: Record<string, unknown> }).forms;
  for (const r of rows) {
    it(r.name, async () => {
      const { as, ...rest } = r.options ?? {};
      core = mock.create({ step: 1, pageBytes: 3000, forms: { "@models": fixture.catalog, ...forms }, system: fixture.worn, ...rest, ...(as ? { pick: { as } } : {}) } as Parameters<typeof mock.create>[0]);
      client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
      const got = await client.connection.call("figaro.models.pick", r.params).then(
        (result) => ({ result }),
        (err: Error) => ({ error: err.message }),
      );
      expect(got).toEqual(r.expect);
    });
  }
});
