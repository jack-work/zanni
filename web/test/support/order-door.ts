import { readFileSync } from "node:fs";
import { createStore } from "jotai";
import { AriaClient } from "figaro-forms/aria";
import { entriesOf } from "../../src/order/queue";
import { graphOf, type Graph } from "../../src/order/graph";
import { namerOf } from "../../src/order/roles";
import { orderClientAtom, pageAtom, treeStateAtom } from "../../src/order/state";
import { mock } from "../mock";

export interface Role {
  id: string;
  name: string;
  target: string;
  form: { queue?: Record<string, Record<string, unknown>> } & Record<string, unknown>;
}

export const fixture = JSON.parse(readFileSync("test/fixtures/order-queues.json", "utf8")) as { roles: Role[]; topology: Record<string, string> };

export const NOW = Date.parse("2026-11-25T20:30:00Z");

async function until<T>(read: () => T | undefined): Promise<T> {
  for (let i = 0; i < 300; i++) {
    const v = read();
    if (v !== undefined) return v;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("never arrived");
}

export function crowdRoles(n: number): Role[] {
  const out: Role[] = [];
  for (let c = 0; c < n; c++) {
    const h = (0xfa000000 + c).toString(16);
    const target = h + h + h + h;
    const id = "@c0de" + (0x1000 + c).toString(16).padStart(4, "0");
    const name = "Crowd Seat " + c;
    const reports = c < 20 ? "@c0de0001" : "@c0de" + (0x1000 + (c % 20)).toString(16);
    out.push({ id, name, target, form: { name, "role-name": name, "target-aria": target, chartered: { seat: "seat" + c, regiment: c % 2 ? "frontend" : "backend", "reports-to": reports, root: "@c0de0001" } } });
  }
  return out;
}

export async function fixtureGraph(crowd = 0): Promise<Graph> {
  const core = (mock as unknown as { create(o: object): any }).create({ step: 1, roles: [...fixture.roles, ...crowdRoles(crowd)], topology: fixture.topology, figaros: crowd });
  const client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
  const store = createStore();
  store.set(orderClientAtom, client);
  const stops = [store.sub(pageAtom, () => {})];
  const { view, reads } = await until(() => {
    const p = store.get(pageAtom);
    return p.complete && p.view.kind === "ready" ? { view: p.view, reads: p.reads } : undefined;
  });
  const failed = reads.filter((r) => r.form.phase !== "ready" || r.form.refusal !== undefined);
  if (failed.length) throw new Error("the fixture door settled reads that are not ready: " + failed.map((r) => r.id + " " + (r.form.refusal ?? r.form.phase)).join(", "));
  const entries = new Map(reads.flatMap((r) => (r.queue ? [[r.id.replace(/^@/, ""), entriesOf(r.form.root)] as const] : [])));
  const tree = store.get(treeStateAtom);
  const graph = graphOf({ topology: view.topology, atlas: view.atlas, entries, nameOf: (aria) => namerOf(tree)(aria), now: NOW });
  for (const stop of stops) stop();
  client.close();
  return graph;
}
