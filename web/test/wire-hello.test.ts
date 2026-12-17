import { afterEach, describe, expect, it } from "vitest";
import { waitFor } from "@testing-library/react";
import { AriaClient } from "figaro-forms/aria";
import fixture from "./fixtures/wire-hello.json";
import { mock } from "./mock";

type Row = {
  name: string;
  client?: boolean;
  lapse?: boolean;
  ask?: number;
  expect: { hellos?: number[]; answer?: number; error?: number };
};

const open: AriaClient[] = [];
afterEach(() => open.splice(0).forEach((c) => c.close()));

type Lapsing = { lapse(): number; calls: { method: string; params: Record<string, unknown> }[] };

const hellos = (core: Lapsing) =>
  core.calls.filter((c) => c.method === "angelus.hello").map((c) => c.params.version);

async function clientRow(row: Row) {
  const core = mock.create({ step: 1 }) as unknown as Lapsing & { dial: ConstructorParameters<typeof AriaClient>[0]["dial"] };
  const client = new AriaClient({ dial: core.dial, retryMinMs: 20, retryMaxMs: 40 });
  open.push(client);
  await waitFor(() => expect(client.hello).toBeDefined());
  if (row.lapse) {
    expect(core.lapse()).toBe(1);
    await waitFor(() => expect(hellos(core)).toHaveLength(2));
    await waitFor(() => expect(client.hello).toBeDefined());
  }
  expect(hellos(core)).toEqual(row.expect.hellos);
  expect(client.hello?.version).toBe(row.expect.answer);
}

async function mockRow(row: Row) {
  const core = mock.create({ step: 1 }) as unknown as { attach(sink: { text(s: string): void; close(): void }): { receive(t: string): void } };
  const got: { result?: { version: number }; error?: { code: number } }[] = [];
  const conn = core.attach({ text: (s) => got.push(JSON.parse(s)), close: () => {} });
  conn.receive(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "angelus.hello", params: { version: row.ask } }));
  expect(got).toHaveLength(1);
  if (row.expect.error !== undefined) {
    expect(got[0]!.error?.code).toBe(row.expect.error);
    expect(got[0]!.result).toBeUndefined();
  } else {
    expect(got[0]!.result?.version).toBe(row.expect.answer);
  }
}

describe("wire hello (fixtures/wire-hello.json)", () => {
  for (const row of fixture.rows as Row[]) {
    it(row.name, () => (row.client ? clientRow(row) : mockRow(row)));
  }
});
