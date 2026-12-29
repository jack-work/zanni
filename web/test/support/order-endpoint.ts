import { readFileSync } from "node:fs";
import { createStore } from "jotai";
import { AriaClient } from "figaro-forms/aria";
import { orderClientAtom, pageAtom, type Page } from "../../src/order/state";
import { mock } from "../mock";

export interface Role {
  id: string;
  name: string;
  target: string;
  form: { queue?: Record<string, Record<string, unknown>> } & Record<string, unknown>;
}

export const fixture = JSON.parse(readFileSync("test/fixtures/order-queues.json", "utf8")) as { roles: Role[]; topology: Record<string, string> };

async function until<T>(read: () => T | undefined): Promise<T> {
  for (let i = 0; i < 300; i++) {
    const v = read();
    if (v !== undefined) return v;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("never arrived");
}

export async function settledPage(): Promise<Page> {
  const core = (mock as unknown as { create(o: object): any }).create({ step: 1, roles: fixture.roles, topology: fixture.topology });
  const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
  const store = createStore();
  store.set(orderClientAtom, client);
  const stop = store.sub(pageAtom, () => {});
  const page = await until(() => {
    const p = store.get(pageAtom);
    return p.complete && p.view.kind === "ready" ? p : undefined;
  });
  const failed = page.reads.filter((r) => r.form.phase !== "ready" || r.form.refusal !== undefined);
  if (failed.length) throw new Error("the fixture endpoint settled reads that are not ready: " + failed.map((r) => r.id + " " + (r.form.refusal ?? r.form.phase)).join(", "));
  stop();
  client.close();
  return page;
}
