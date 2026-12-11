import { describe, expect, it } from "vitest";
import rows from "./fixtures/look-query.json";
import { lookFromQuery, themeSheets } from "../src/look/pick";

describe("look from the address", () => {
  it.each(rows.rows)("$name", ({ search, worn, want }) => {
    expect(lookFromQuery(search, worn)).toEqual(want);
  });

  it("offers exactly the themes the tokens build", () => {
    expect(Object.keys(themeSheets).sort()).toEqual(["band", "figaro", "registro", "tree"]);
  });
});
