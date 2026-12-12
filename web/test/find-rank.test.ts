import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rankFound } from "zanni-react/jotai/lib/find";

const fixture = JSON.parse(readFileSync("test/fixtures/find-rank.json", "utf8")) as { rows: { name: string; query: string; listed: never[]; expect: string[] }[] };

describe("ranking found figaros (find-rank.json)", () => {
  for (const r of fixture.rows) it(r.name, () => expect(rankFound(r.listed, r.query).map((x) => x.id)).toEqual(r.expect));
});
