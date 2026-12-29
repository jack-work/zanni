import { FormsClient, type Dial, type Json, type JsonObject } from "figaro-forms";
import quill from "../../tree/fixture.json";
import ariaMock from "../../../examples/aria-mock.js";

export const MOCK_FORM = "@c0ffee7e1a";

interface Doc {
  people: {
    id: string;
    name: string | null;
    given: string | null;
    family?: string | null;
    born: unknown;
    died: unknown;
  }[];
  unions: { id: string; partners: string[]; children: string[] }[];
}

const ordered = (list: string[]) => Object.fromEntries(list.map((id, i) => [id, { order: i + 1 }]));
const members = (list: string[]) => Object.fromEntries(list.map((id) => [id, true]));

function leaves(o: Record<string, unknown>): JsonObject {
  const out: Record<string, Json> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v == null) continue;
    if (typeof v === "object" && !Array.isArray(v)) {
      const inner = leaves(v as Record<string, unknown>);
      if (Object.keys(inner).length) out[k] = inner;
    } else out[k] = v as Json;
  }
  return out;
}

export function formFromTree(doc: Doc): JsonObject {
  return {
    meta: { schema: 1, subject: "import the sample tree" },
    people: Object.fromEntries(
      doc.people.map((p) => [
        p.id,
        leaves({ name: p.name, given: p.given, family: p.family, born: p.born, died: p.died }),
      ]),
    ),
    unions: Object.fromEntries(
      doc.unions.map((u) => [
        u.id,
        leaves({ partners: members(u.partners), children: ordered(u.children) }),
      ]),
    ),
  };
}

export interface MockTreeEndpoint {
  readonly dial: Dial;
  readonly ref: string;
  elsewhere(): Promise<string>;
}

export function mockTreeEndpoint(): MockTreeEndpoint {
  const make = (ariaMock as { create(o: unknown): { dial: Dial } }).create;
  const core = make({ step: 0, forms: { [MOCK_FORM]: formFromTree(quill as Doc) } });
  const editor = new FormsClient({ dial: core.dial, client: "mock-editor" });
  const form = editor.retain(MOCK_FORM);
  let turn = 0;
  return {
    dial: core.dial,
    ref: MOCK_FORM,
    async elsewhere() {
      await form.ready();
      turn++;
      const pid = "hollis";
      const name = turn % 2 ? "Hollis Quillfeather the Younger" : "Hollis Quillfeather";
      await form.set(["people", pid, "name"], name);
      await form.set(["meta", "subject"], `${name}: renamed by another editor`);
      return name;
    },
  };
}
