import quill from "../../tree/fixture.json?raw";
import { sha256, type TreeSource } from "./trees";

const person = (id: string, name: string, given: string, born: string | null) => ({
  id,
  name,
  given,
  born: { date: born, place: born ? "Saltmere" : null },
  died: { date: null, place: null },
});

const pick = (o: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

function project(doc: { people: Record<string, unknown>[]; unions: Record<string, unknown>[] }) {
  return JSON.stringify({
    version: 1,
    people: doc.people.map((p) => pick(p, ["id", "name", "given", "born", "died", "aka"])),
    unions: doc.unions.map((u) => pick(u, ["id", "partners", "children"])),
  });
}

const ashgrove = JSON.stringify({
  version: 1,
  people: [
    person("orrin", "Orrin Ashgrove", "Orrin", null),
    person("tamsin", "Tamsin Wexley", "Tamsin", null),
    {
      ...person("pell", "Pell Ashgrove", "Pell", null),
      aka: [{ name: "Peadar Ó Fuinseann", source: "school roll" }],
    },
    person("idony", "Idony Ashgrove", "Idony", null),
    person("corwen", "Corwen Ashgrove", "Corwen", null),
  ],
  unions: [
    { id: "a1", partners: ["orrin", "tamsin"], children: ["pell", "idony"] },
    { id: "a2", partners: ["pell"], children: ["corwen"] },
  ],
});

const STAMP = "2026-12-14T18:00:00Z";
const enc = (s: string) => new TextEncoder().encode(s);

async function entry(
  id: string,
  label: string,
  body: string,
  editable: boolean,
  privacy: string,
  tamper = false,
) {
  const bytes = enc(body);
  const sum = await sha256(bytes);
  const data = `/trees/data/${id}.${sum}.json`;
  return {
    meta: { id, label, data, sha256: sum, version: 1, updated: STAMP, editable, privacy },
    bytes: tamper ? enc(body + " ") : bytes,
  };
}

export async function treesMock(fail: string | null): Promise<TreeSource> {
  const list = [
    await entry("quillfeather", "Quillfeather", project(JSON.parse(quill)), true, "living-detail"),
    await entry("ashgrove", "Ashgrove (sample)", ashgrove, false, "names-relations"),
    ...(fail === "hash"
      ? [await entry("broken", "Broken sample", ashgrove, false, "names-relations", true)]
      : []),
  ];
  const trees = list.map((e) => e.meta);
  const index = { schema: 1, default: "quillfeather", generated: STAMP, trees };
  const files = new Map(list.map((e) => [e.meta.data, e.bytes]));
  return {
    index: async () => {
      if (fail === "index") throw new Error("the tree list is unavailable");
      return enc(JSON.stringify(index));
    },
    data: async (path) => {
      const bytes = files.get(path);
      if (!bytes) throw new Error("the tree answered 404");
      return bytes;
    },
  };
}
