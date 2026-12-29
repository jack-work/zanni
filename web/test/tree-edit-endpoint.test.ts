import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check } from "../src/tree/edit/check";
import { httpEndpoint } from "../src/tree/edit/endpoint";
import { mockServer } from "../src/tree/edit/mock";
import type { Answer, Edit, TreeDoc } from "../src/tree/edit/model";

interface Expect {
  ok?: boolean;
  subject?: string;
  status?: number;
  rules?: string[];
  fix?: Record<string, string>;
  commit?: number;
}
interface Step {
  edit?: Edit;
  revert?: number;
  base?: "start";
  answer: Expect;
}
interface Row {
  name: string;
  user: string | null;
  setup?: { writes?: boolean; store?: "up" | "down" };
  patch?: [string, unknown][];
  steps: Step[];
  after?: Record<string, Record<string, unknown> | null>;
  history?: number;
}
interface WireRow {
  name: string;
  user: string | null;
  method: string;
  path: string;
  type?: string;
  payload?: unknown;
  raw?: string;
  pad?: number;
  origin?: string;
  setup?: { writes?: boolean; store?: "up" | "down"; origin?: string };
  status: number;
  body: Record<string, unknown>;
}
interface Fixture {
  wire: WireRow[];
  editors: string[];
  date: string;
  seed: TreeDoc;
  rows: Row[];
  checks: { name: string; set: [string, unknown][]; rules: string[] }[];
}

const fixture = JSON.parse(readFileSync("test/fixtures/tree-edit/endpoint.json", "utf8")) as Fixture;
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function patched(seed: TreeDoc, set: [string, unknown][]): TreeDoc {
  const doc = copy(seed) as unknown as Record<string, unknown>;
  for (const [path, value] of set) {
    const keys = path.split(".");
    const last = keys.pop()!;
    let at = doc;
    for (const k of keys) at = at[k] as Record<string, unknown>;
    at[last] = value;
  }
  return doc as unknown as TreeDoc;
}

function record(doc: TreeDoc, id: string): object | undefined {
  return [...doc.people, ...doc.unions, ...doc.sources, ...(doc.collections ?? [])].find(
    (r) => r.id === id,
  );
}

function seen(answer: Answer, shas: string[]): Expect {
  if (answer.ok) return { ok: true, subject: answer.subject };
  const out: Expect = {
    status: answer.status,
    rules: [...new Set(answer.reasons.map((r) => r.rule))].sort(),
  };
  const fix = answer.reasons.find((r) => r.fix)?.fix;
  if (fix) out.fix = fix as Record<string, string>;
  const commit = answer.commit ?? answer.reasons.find((r) => r.commit)?.commit;
  if (commit) out.commit = shas.indexOf(commit);
  return out;
}

const ROOT = "c0de000" + "0".repeat(33);

describe("the mock edit endpoint answers as the design says", () => {
  for (const row of fixture.rows) {
    it(row.name, async () => {
      const server = mockServer({
        doc: patched(fixture.seed, row.patch ?? []),
        user: row.user,
        editors: fixture.editors,
        now: () => new Date(fixture.date),
        ...row.setup,
      });
      const endpoint = httpEndpoint({
        base: "",
        login: () => "",
        logout: () => "",
        here: () => "",
        fetch: server.fetch,
      });
      const head = () =>
        (server.handle("GET", "/_edit/status").body as { data?: { sha?: string } }).data?.sha ??
        ROOT;
      const shas: string[] = [];
      for (const step of row.steps) {
        const base = step.base === "start" ? ROOT : head();
        const answer = step.edit
          ? await endpoint.write(base, step.edit)
          : await endpoint.revert(base, shas[step.revert!]!);
        shas.push(answer.ok ? answer.sha : "");
        const want = {
          ...step.answer,
          ...(step.answer.rules ? { rules: [...step.answer.rules].sort() } : {}),
        };
        expect(seen(answer, shas), JSON.stringify(answer)).toEqual(want);
      }
      const read = server.handle("GET", "/_edit/tree");
      if (read.status !== 200) {
        expect(row.after ?? {}).toEqual({});
        return;
      }
      const doc = (read.body as { doc: TreeDoc }).doc;
      for (const [id, want] of Object.entries(row.after ?? {})) {
        if (want === null) expect(record(doc, id), id).toBeUndefined();
        else expect(record(doc, id), id).toMatchObject(want);
      }
      if (row.history !== undefined) expect((await endpoint.history()).length).toBe(row.history);
      expect(check(doc)).toEqual([]);
    });
  }
});

describe("the mock endpoint speaks the edit service's wire contract", () => {
  for (const row of fixture.wire) {
    it(row.name, () => {
      const server = mockServer({
        doc: copy(fixture.seed),
        user: row.user,
        editors: fixture.editors,
        ...row.setup,
      });
      const payload = row.pad
        ? { ...(row.payload as object), text: "x".repeat(row.pad) }
        : row.payload;
      const body = row.raw ?? (payload === undefined ? undefined : JSON.stringify(payload));
      const wire = server.handle(row.method, row.path, {
        ...(body === undefined ? {} : { body }),
        ...(row.type ? { type: row.type } : {}),
        ...(row.origin ? { origin: row.origin } : {}),
      });
      expect(wire.status).toBe(row.status);
      expect(wire.body).toMatchObject(row.body);
      expect(JSON.stringify(wire.body)).not.toContain("Location");
    });
  }
});

describe("the structural check breaks the rules each change breaks, and no others", () => {
  for (const row of fixture.checks) {
    it(row.name, () => {
      const doc = patched(fixture.seed, row.set);
      const rules = [...new Set(check(doc).map((r) => r.rule))].sort();
      expect(rules).toEqual([...row.rules].sort());
    });
  }
});
