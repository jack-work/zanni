import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { familiesOf, type Family } from "../src/tree/families";

interface Case {
  readonly name: string;
  readonly edges: [string, string][];
  readonly couples: [string, string][];
  readonly families: Family[];
}

const { cases } = JSON.parse(readFileSync("test/fixtures/tree-families.json", "utf8")) as { cases: Case[] };

describe("the family tree reads each child's family from its own parents", () => {
  it.each(cases)("$name", ({ edges, couples, families }) => {
    expect(familiesOf(edges, couples)).toEqual(families);
  });
});
