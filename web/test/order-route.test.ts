import { readFileSync } from "node:fs";
import { createStore } from "jotai";
import { describe, expect, it } from "vitest";
import { hashAtom, orderRouteAtom } from "../src/order/state";

interface Row {
  hash: string;
  route: { central?: string; node?: string; entry?: string };
}

const { rows } = JSON.parse(readFileSync("test/fixtures/order-routes.json", "utf8")) as { rows: Row[] };

describe("the order app's route", () => {
  it.each(rows)("reads $hash", ({ hash, route }) => {
    const store = createStore();
    store.set(hashAtom, hash);
    expect(store.get(orderRouteAtom)).toEqual({ central: route.central, node: route.node, entry: route.entry });
  });
});
