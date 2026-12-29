import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import { AriaClient } from "figaro-forms/aria";
import { App } from "../src/app";
import { bootAtom } from "zanni-react/jotai";
import { mock, type MockCore } from "./mock";

const MAIN = "c0ffee01".repeat(4);
const NOW = Date.now();

const catalog = {
  anthropic: {
    ir: 3,
    refreshed_at: NOW - 2 * 3_600_000,
    models: {
      "claude-sonnet-5": { name: "Sonnet Demo", context: { default: 1000000 }, max_output: 128000, reasoning: true, src: { context: "api" } },
      "claude-haiku-demo": { name: "Haiku Demo", context: { default: 200000 } },
      "claude-hidden": { name: "Hidden", hidden: true },
    },
  },
  zeta: { ir: 3, attempted_at: NOW - 60_000, error: "zeta: sign-in expired", models: {} },
  acme: { ir: 3, refreshed_at: NOW - 5 * 60_000, models: {}, upstreams: { relay: { models: { "quill-2": { name: "Quill 2" } } } } },
};

type Core = MockCore & { setForm(id: string, root: unknown): void };
let core: Core;
let client: AriaClient;

async function attend(o: { forms?: Record<string, unknown>; denied?: Record<string, string> } = { forms: { "@models": catalog } }) {
  core = (mock as unknown as { create(o: unknown): Core }).create({ step: 1, pageBytes: 3000, ...o });
  client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
  window.location.hash = "#/home/" + MAIN;
  const store = createStore();
  store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "" });
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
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
const row = (id: string) => pit().querySelector<HTMLElement>(`.zr-pit-row[data-id="${id}"]`);
const modelRows = () => [...pit().querySelectorAll<HTMLElement>(".fw-model-row")].map((r) => r.dataset.id);

afterEach(() => {
  client?.close();
  window.location.hash = "";
  window.localStorage.clear();
});

describe("the models view", () => {
  it(":models opens it on the attended aria's provider, with its model marked and hidden entries left out", async () => {
    await attend();
    await run("models");
    await waitFor(() => expect(pit().querySelector(".fw-pit-title")!.textContent).toMatch(/Models$/));
    await waitFor(() => expect(modelRows()).toEqual(["anthropic:claude-haiku-demo", "anthropic:claude-sonnet-5"]));
    const facts = [...pit().querySelectorAll(".fw-pit-fact")].map((f) => f.textContent);
    expect(facts).toEqual(["Provideranthropic", "Modelclaude-sonnet-5"]);
    expect(row("anthropic:claude-sonnet-5")!.getAttribute("aria-current")).toBe("true");
    expect(row("anthropic:claude-haiku-demo")!.getAttribute("aria-current")).toBeNull();
    expect(row("anthropic")!.getAttribute("aria-current")).toBe("true");
    expect(row("zeta")!.querySelector(".zr-pit-row-sub")!.textContent).toBe("failed 1m ago: zeta: sign-in expired");
    expect(row("acme")!.querySelector(".zr-pit-row-sub")!.textContent).toBe("listed 5m ago");
  });

  it("opens a provider to its upstream models and a model to its facts, and writes nothing", async () => {
    await attend();
    await run("models");
    await waitFor(() => expect(row("acme")).toBeTruthy());
    fireEvent.click(row("acme")!);
    expect(modelRows()).toContain("acme:relay/quill-2");
    fireEvent.click(row("anthropic:claude-sonnet-5")!);
    const detail = row("anthropic:claude-sonnet-5")!.parentElement!.querySelector(".fw-model-facts")!;
    expect([...detail.querySelectorAll(".fw-pit-fact")].map((f) => f.textContent)).toEqual(["Idclaude-sonnet-5", "NameSonnet Demo", "Context1.0m", "Max out128.0k", "Reasoningyes", "Sourceapi"]);
    expect(core.calls.filter((c) => c.method === "figaro.set" || c.method === "figaro.models.pick")).toEqual([]);
  });

  it("follows the catalog as the daemon relists it", async () => {
    await attend();
    await run("models");
    await waitFor(() => expect(modelRows()).toHaveLength(2));
    act(() => {
      core.setForm("@models", { ...catalog, anthropic: { ...catalog.anthropic, models: { ...catalog.anthropic.models, "claude-new-demo": { name: "New Demo" } } } });
    });
    await waitFor(() => expect(modelRows()).toContain("anthropic:claude-new-demo"));
  });

  it("is a row in the controls that names the worn model", async () => {
    await attend();
    await waitFor(() => expect(document.querySelector(".zr-pit-knob")).toBeTruthy());
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Open controls" }));
    });
    const models = await waitFor(() => {
      const r = document.querySelector<HTMLElement>(".zr-pit-row[data-action='models']");
      expect(r?.querySelector(".zr-pit-row-meta")?.textContent).toBe("claude-sonnet-5");
      return r!;
    });
    act(() => {
      fireEvent.click(models);
    });
    await waitFor(() => expect(modelRows()).toHaveLength(2));
  });

  it("says so when the endpoint will not show the catalog", async () => {
    await attend({ denied: { "@models": "figaro: @models denied to this principal" } });
    await run("models");
    await waitFor(() => expect(pit().textContent).toMatch(/No model catalog: /));
    expect(modelRows()).toEqual([]);
  });
});
