import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ASKS_FORM } from "../../packages/react/src/jotai/state/asks";
import { ANSWERS_FORM } from "../src/order/answers";

const doc = JSON.parse(readFileSync("test/fixtures/form-bindings.json", "utf8")) as { rows: { constant: string; name: string }[] };
const bound: Record<string, string> = { ASKS_FORM, ANSWERS_FORM };

describe("the pages bind their forms by name", () => {
  it("has a row for every bound form constant", () => {
    expect(doc.rows.map((r) => r.constant).sort()).toEqual(Object.keys(bound).sort());
  });

  for (const row of doc.rows) {
    it(row.constant + " is " + row.name, () => {
      expect(bound[row.constant]).toBe(row.name);
    });
  }
});
