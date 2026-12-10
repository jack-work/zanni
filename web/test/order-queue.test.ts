import { readFileSync } from "node:fs";
import type { JsonObject } from "figaro-forms";
import { describe, expect, it } from "vitest";
import { entriesOf, leaseOf, orderHash, parseOrderRoute, safeHref, sourceHref } from "../src/order/queue";

const fixture = JSON.parse(readFileSync("test/fixtures/order-queues.json", "utf8")) as { roles: { name: string; form: JsonObject }[] };
const form = (name: string) => fixture.roles.find((r) => r.name === name)!.form;
const raw = (extra: Record<string, unknown>): JsonObject => ({ kind: "work", title: "t", state: "posted", ...extra }) as JsonObject;
const root = (queue: Record<string, JsonObject>): JsonObject => ({ queue }) as JsonObject;

describe("entries of a role form", () => {
  it("reads every contract field of the widget queue", () => {
    const entries = entriesOf(form("Widget Work"));
    const catalogue = entries.find((e) => e.title === "Ship the widget catalogue")!;
    expect(catalogue.kind).toBe("work");
    expect(catalogue.state).toBe("claimed");
    expect(catalogue.claimedBy).toMatchObject({ role: "Widget Engineer", leaseUntil: "2026-11-25T21:05:00Z" });
    expect(catalogue.amendments).toHaveLength(2);
    expect(catalogue.amendments[1]!.body?.bytes).toBe(912);
    expect(catalogue.commits).toEqual(["4f1c9ad", "9be02e7"]);
    expect(catalogue.links).toHaveLength(2);
    expect(catalogue.attention).toBe("owner");
    expect(catalogue.body?.uri).toMatch(/^https:/);
    expect(catalogue.extra).toEqual([]);
  });

  it("keeps keys the contract does not name, so a full view loses nothing", () => {
    const [e] = entriesOf(root({ A: raw({ detail: "long text", zeta: 1 }) }));
    expect(e!.extra).toEqual([["detail", "long text"], ["zeta", 1]]);
  });

  it("is empty for a role with no queue, a queue that is not an object, or no form", () => {
    expect(entriesOf(form("Idle Scout"))).toEqual([]);
    expect(entriesOf({ queue: "nope" })).toEqual([]);
    expect(entriesOf(undefined)).toEqual([]);
  });

  it("skips an entry that is not an object and survives wrong field types", () => {
    const entries = entriesOf(root({ A: "x" as never, B: raw({ children: "no", amendments: [1, { note: 2 }], claimed_by: 4, priority: "high", body: { uri: 7 } }) }));
    expect(entries.map((e) => e.id)).toEqual(["B"]);
    const b = entries[0]!;
    expect(b.children).toEqual([]);
    expect(b.amendments).toHaveLength(1);
    expect(b.claimedBy).toBeUndefined();
    expect(b.priority).toBeUndefined();
    expect(b.body).toBeUndefined();
  });
});

describe("summaries and links", () => {
  it("tells a live lease from a lapsed one and from none", () => {
    const claim = { role: "r", aria: "a", at: "", leaseUntil: "2026-11-25T21:00:00Z" };
    const now = Date.parse("2026-11-25T20:30:00Z");
    expect(leaseOf(claim, now)).toEqual({ kind: "live", leftMs: 30 * 60000 });
    expect(leaseOf(claim, now + 60 * 60000)).toEqual({ kind: "lapsed", overMs: 30 * 60000 });
    expect(leaseOf({ ...claim, leaseUntil: "soon" }, now)).toEqual({ kind: "none" });
    expect(leaseOf(undefined, now)).toEqual({ kind: "none" });
  });

  it("links only http and https", () => {
    expect(safeHref("https://keel.example.test/diff/1")).toBe("https://keel.example.test/diff/1");
    expect(safeHref("javascript:alert(1)")).toBeUndefined();
    expect(safeHref("data:text/html,x")).toBeUndefined();
    expect(safeHref("garage://orders/abc")).toBeUndefined();
    expect(safeHref("not a url")).toBeUndefined();
  });
});

describe("the page route", () => {
  const none = { central: undefined, node: undefined, entry: undefined };

  it("round-trips a node and an entry", () => {
    expect(parseOrderRoute(orderHash("@c0de0001", "@7e1a0001", "clear-lens"))).toEqual({ central: "@c0de0001", node: "@7e1a0001", entry: "clear-lens" });
    expect(parseOrderRoute(orderHash("@c0de0001"))).toEqual({ ...none, central: "@c0de0001" });
    expect(parseOrderRoute("#/")).toEqual(none);
    expect(parseOrderRoute("")).toEqual(none);
    expect(parseOrderRoute("#/%E0%A4%A")).toEqual(none);
    expect(parseOrderRoute("#/%40c0de0001?view=command")).toEqual({ ...none, central: "@c0de0001" });
  });
});

describe("an entry's source as a link", () => {
  const { rows } = JSON.parse(readFileSync("test/fixtures/order-source-href.json", "utf8")) as { rows: [string, string | null][] };
  it.each(rows)("%s", (source, href) => {
    expect(sourceHref(source) ?? null).toBe(href);
  });
});
