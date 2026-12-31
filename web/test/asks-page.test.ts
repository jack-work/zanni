import { readFileSync } from "node:fs";
import { cleanup, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AriaClient } from "figaro-forms/aria";
import { mock } from "./mock";

const { roles, topology } = JSON.parse(readFileSync("test/fixtures/order-queues.json", "utf8")) as { roles: { form: { queue?: Record<string, { attention?: string }> } }[]; topology: object };
for (const role of roles) for (const entry of Object.values(role.form.queue ?? {})) if (entry.attention) entry.attention = "miller";
const [asking] = roles.flatMap((r) => Object.values(r.form.queue ?? {})) as { attention?: string; state?: string; branch?: string; repo?: string }[];
Object.assign(asking!, { attention: "miller", state: "open", branch: "lane/c0de", repo: "zanni" });

vi.mock("../src/order/endpoint", () => ({
  liveEndpoint: () => {
    const core = (mock as unknown as { create(o: object): any }).create({ step: 1, roles, topology });
    return new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
  },
}));

const ALL_READ_MS = 1500;
const MILL = { "data-person": "miller", "data-keel": "https://keel.example.org/_keel/" };

async function open(page: "asks" | "order", words: Record<string, string>) {
  vi.resetModules();
  document.body.innerHTML = '<div id="app"></div>';
  for (const [name, said] of Object.entries(words)) document.getElementById("app")!.setAttribute(name, said);
  window.location.hash = "#/asks";
  await (page === "asks" ? import("../src/asks/main") : import("../src/order/main"));
}
const asked = () => document.querySelectorAll(".ord-ask").length;

describe.each(["asks", "order"] as const)("the asks board on the %s page", (page) => {
  beforeEach(cleanup);
  afterEach(() => {
    document.body.innerHTML = "";
    window.location.hash = "";
  });

  it("asks the person its host names", async () => {
    await open(page, MILL);
    await waitFor(() => expect(asked()).toBeGreaterThan(1), { timeout: 4000 });
    const all = asked();
    await open(page, { ...MILL, "data-person": "nobody" });
    await new Promise((done) => setTimeout(done, ALL_READ_MS));
    expect(asked()).toBeLessThan(all);
  });
});
