import { readFileSync } from "node:fs";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import { AriaClient } from "figaro-forms/aria";
import { App } from "../src/order/app";
import { orderClientAtom } from "../src/order/state";
import { mock } from "./mock";

type MockCore = { setForm(id: string, root: object): void; drop(): number };
type Role = { id: string; name: string; form: Record<string, unknown> };
const queues = JSON.parse(readFileSync("test/fixtures/order-queues.json", "utf8")) as { roles: Role[]; topology: Record<string, string> };
const doc = JSON.parse(readFileSync("test/fixtures/answers-bind.json", "utf8")) as {
  ask: string;
  cases: { name: string; forms: Record<string, object>; mock?: object; steps?: Step[]; unread: string | null; yes: "enabled" | "disabled"; state?: string }[];
};
type Step = { tap: string } | { setForm: Record<string, object> } | { drop: true };

function visit(forms: Record<string, object>, extra: object = {}): MockCore {
  const roles = structuredClone(queues.roles);
  roles.find((r) => r.name === "Crown")!.form.comms = { pending: { "widget-keys": "Rotate the widget keys." } };
  window.location.hash = "#/asks/" + encodeURIComponent(doc.ask);
  const core = (mock as unknown as { create(o: object): any }).create({ step: 1, roles, topology: queues.topology, forms, ...extra });
  const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40, sessionRefused: async () => false });
  const store = createStore();
  store.set(orderClientAtom, client);
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
  return core;
}

afterEach(() => {
  window.location.hash = "";
});

describe("the order page reads the answers form it binds by name", () => {
  for (const c of doc.cases) {
    it(c.name, async () => {
      const core = visit(c.forms, c.mock);
      await waitFor(() => expect(document.querySelector('[data-field="answer"] [data-choice="yes"]')).toBeTruthy(), { timeout: 3000 });
      for (const step of c.steps ?? []) {
        if ("tap" in step) {
          await waitFor(() => expect(document.querySelector<HTMLButtonElement>(`[data-choice="${step.tap}"]`)!.disabled).toBe(false), { timeout: 3000 });
          await act(async () => fireEvent.click(document.querySelector(`[data-choice="${step.tap}"]`)!));
        } else if ("setForm" in step) {
          for (const [id, root] of Object.entries(step.setForm)) core.setForm(id, root);
        } else await act(async () => void core.drop());
      }
      await waitFor(
        () => {
          const note = document.querySelector('[data-field="answers-unread"]')?.textContent ?? null;
          if (c.unread === null) expect(note).toBeNull();
          else expect(note ?? "").toMatch(new RegExp(c.unread));
          const yes = document.querySelector<HTMLButtonElement>('[data-choice="yes"]')!;
          expect(yes.disabled).toBe(c.yes === "disabled");
          if (c.state) expect(document.querySelector('[data-field="answer"]')!.getAttribute("data-state")).toBe(c.state);
        },
        { timeout: 3000 },
      );
    });
  }
});
