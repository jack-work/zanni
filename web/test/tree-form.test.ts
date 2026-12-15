import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FormsClient, type Dial, type JsonObject } from "figaro-forms";
import { bootForm, treeFromForm } from "../src/tree/form";
import { treeFormAsked } from "../src/tree/form-asked";
import type { Family } from "../src/tree/island";
import { mock } from "./mock";

interface Paint { title: string; people: number; fresh: boolean; named?: string }
interface ClientRow {
  name: string;
  ref: string;
  forms: Record<string, "sample">;
  denied?: Record<string, string>;
  endpoint?: "silent";
  patienceMs?: number;
  edits: [string[], string][];
  paints: Paint[];
  line: string;
  failed: boolean;
}
const fx = JSON.parse(readFileSync("test/fixtures/tree-form.json", "utf8")) as {
  shape: { name: string; form: JsonObject; tree: unknown }[];
  client: ClientRow[];
  sample: JsonObject;
  asked: { name: string; url: string; dev: boolean; expect: string | null }[];
};

const settle = () => new Promise((r) => setTimeout(r, 60));

describe("the tree form becomes the painter's tree", () => {
  for (const row of fx.shape) it(row.name, () => expect(treeFromForm(row.form)).toEqual(row.tree));
});

describe("only a dev host turns the form path on", () => {
  const testDev = /^[a-z0-9-]+\.example\.dev$/;
  for (const row of fx.asked) {
    it(row.name, () => {
      const u = new URL(row.url);
      expect(testDev.test(u.hostname)).toBe(row.dev);
      expect(treeFormAsked(u, testDev)).toBe(row.expect);
    });
  }
});

describe("the page reads the tree form through the endpoint", () => {
  for (const row of fx.client) {
    it(row.name, async () => {
      document.body.replaceChildren();
      document.documentElement.className = "";
      const forms = Object.fromEntries(Object.entries(row.forms).map(([id]) => [id, fx.sample]));
      const core = mock.create({ step: 0, forms, ...(row.denied ? { denied: row.denied } : {}) }) as unknown as { dial: Dial };
      const head = document.createElement("header");
      document.body.append(head);
      const paints: Paint[] = [];
      const view = {
        head, canonical: true, pick: null, drawn: null, leaveEdit: null, redraw() {},
        repaint(next: Family, _cards: unknown, _sub: string, fresh = false) {
          const named = row.edits.length && paints.length ? next.nodes.find((n) => n.title === row.edits[0]![1])?.title : undefined;
          paints.push({ title: next.title, people: next.nodes.length, fresh, ...(named ? { named } : {}) });
        },
      };
      const silent: Dial = () => new Promise(() => {});
      const dial = row.endpoint === "silent" ? silent : core.dial;
      const patienceMs = row.patienceMs;
      const label = "the tree form";
      await bootForm(view as never, { ref: row.ref, dial, label, ...(patienceMs ? { patienceMs } : {}) });
      await settle();
      const other = new FormsClient({ dial: core.dial, client: "other-editor" });
      for (const [path, value] of row.edits) {
        const f = other.retain(row.ref);
        await f.ready();
        await f.set(path, value);
        await settle();
      }
      expect(paints).toEqual(row.paints);
      expect(head.querySelector(".tree-form-line")?.textContent).toBe(row.line);
      expect(document.documentElement.classList.contains("tree-failed")).toBe(row.failed);
      expect(document.documentElement.hasAttribute("data-tree-readonly")).toBe(true);
    });
  }
});
