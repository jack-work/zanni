import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { morePage, type FoundPage } from "zanni-react/jotai/lib/find";

interface Row { name: string; shown: FoundPage; page: FoundPage; expect: { ids: string[]; next?: string; refused: number } }
const fixture = JSON.parse(readFileSync("test/fixtures/find-pages.json", "utf8")) as { rows: Row[] };

describe("paging found figaros (find-pages.json)", () => {
  for (const r of fixture.rows) {
    it(r.name, () => {
      const got = morePage(r.shown, r.page);
      expect({ ids: got.rows.map((x) => x.id), ...(got.next !== undefined ? { next: got.next } : {}), refused: got.refused }).toEqual(r.expect);
    });
  }
});
