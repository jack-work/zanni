import type { Cites, Reason, TreeDoc, Union } from "./model";

const PERSON_KEYS = new Set([
  "id",
  "name",
  "given",
  "middle",
  "family",
  "maiden",
  "nickname",
  "sex",
  "born",
  "died",
  "living",
  "notes",
  "sources",
  "cites",
  "confidence",
  "aka",
]);
const UNION_KEYS = new Set(["id", "partners", "children", "married", "sources", "cites"]);
const SOURCE_KEYS = new Set(["id", "kind", "ref", "note", "where", "by", "date"]);
const NOTE_KEYS = new Set(["text", "cites", "by", "date"]);
const COLLECTION_KEYS = new Set(["id", "title", "kind", "members", "root", "note", "cites"]);
const TOP_KEYS = new Set(["version", "root", "people", "unions", "sources", "collections"]);
const KINDS = new Set(["household", "branch", "set"]);

export const PERSON_FIELDS = [
  "given",
  "middle",
  "family",
  "maiden",
  "nickname",
  "name",
  "born.date",
  "born.place",
  "died.date",
  "died.place",
  "living",
  "notes",
] as const;

export function fieldOf(record: object, path: string): unknown {
  let at: unknown = record;
  for (const key of path.split(".")) {
    if (at == null || typeof at !== "object") return undefined;
    at = (at as Record<string, unknown>)[key];
  }
  return at;
}

const present = (v: unknown) => v != null && v !== "" && !(Array.isArray(v) && v.length === 0);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export const yearOf = (date: unknown): number | null => {
  const m = typeof date === "string" ? /(\d{4})/.exec(date) : null;
  return m ? Number(m[1]) : null;
};

const isText = (v: unknown) => v == null || typeof v === "string";
const isList = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "string");
const isCites = (v: unknown) =>
  v == null ||
  (typeof v === "object" && !Array.isArray(v) && Object.values(v as object).every(isList));
const isWhen = (v: unknown) =>
  v == null ||
  (typeof v === "object" &&
    !Array.isArray(v) &&
    Object.keys(v as object).every((k) => k === "date" || k === "place") &&
    isText((v as { date?: unknown }).date) &&
    isText((v as { place?: unknown }).place));
const isNoteList = (v: unknown) =>
  Array.isArray(v) &&
  v.every((n) => {
    if (n == null || typeof n !== "object") return false;
    const note = n as { text?: unknown; cites?: unknown };
    return (
      Object.keys(n).every((k) => NOTE_KEYS.has(k)) &&
      typeof note.text === "string" &&
      (note.cites === undefined || isList(note.cites))
    );
  });
const AKA = { names: 20, name: 80, source: 120 };
const PY_SPACE =
  "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const PADDED = new RegExp(`^[${PY_SPACE}]|[${PY_SPACE}]$`);
const fitText = (v: unknown, most: number) =>
  typeof v === "string" &&
  v !== "" &&
  !PADDED.test(v) &&
  v === v.normalize("NFC") &&
  [...v].length <= most;

function akaProblem(own: unknown, v: unknown): string | null {
  if (v === undefined) return null;
  if (!Array.isArray(v) || v.length > AKA.names)
    return `aka is not a list of at most ${AKA.names} spellings`;
  const seen = new Set<string>();
  for (const a of v) {
    if (a == null || typeof a !== "object" || Array.isArray(a)) return "a spelling is not a record";
    const keys = Object.keys(a);
    if (keys.length !== 2 || !keys.includes("name") || !keys.includes("source"))
      return "a spelling carries fields other than name and source";
    const { name, source } = a as { name: unknown; source: unknown };
    if (!fitText(name, AKA.name))
      return `a spelling is not 1 to ${AKA.name} characters of unpadded NFC text`;
    if (!fitText(source, AKA.source))
      return `a spelling's source is not 1 to ${AKA.source} characters of unpadded NFC text`;
    if (name === own) return `the spelling '${name}' repeats the person's own name`;
    if (seen.has(name as string)) return `the spelling '${name}' is listed twice`;
    seen.add(name as string);
  }
  return null;
}
const isDate = (v: unknown) =>
  v == null || v === "" || (typeof v === "string" && /\d/.test(v) && v.length <= 60);

function schema(doc: TreeDoc, out: Reason[]): boolean {
  const bad = (at: string, message: string) => out.push({ rule: "schema", path: at, message });
  if (doc == null || typeof doc !== "object")
    return (bad("tree", "The tree is not a JSON object."), false);
  for (const k of Object.keys(doc))
    if (!TOP_KEYS.has(k)) bad("tree", `The tree has an unknown field '${k}'.`);
  if (typeof doc.version !== "number") bad("tree", "The tree has no version.");
  for (const k of ["people", "unions", "sources"] as const)
    if (!Array.isArray(doc[k])) bad("tree", `The tree's ${k} is not a list.`);
  if (doc.collections !== undefined && !Array.isArray(doc.collections))
    bad("tree", "The tree's collections is not a list.");
  if (out.length) return false;
  const records: [string, Set<string>, object[]][] = [
    ["person", PERSON_KEYS, doc.people],
    ["union", UNION_KEYS, doc.unions],
    ["source", SOURCE_KEYS, doc.sources],
    ["collection", COLLECTION_KEYS, doc.collections ?? []],
  ];
  for (const [what, keys, list] of records) {
    for (const r of list) {
      const id = (r as { id?: unknown }).id;
      if (typeof id !== "string" || !id) {
        bad(what, `A ${what} has no id.`);
        continue;
      }
      for (const k of Object.keys(r))
        if (!keys.has(k)) bad(id, `${id} has an unknown field '${k}'.`);
    }
  }
  for (const p of doc.people) {
    for (const k of ["name", "given", "middle", "family", "maiden", "nickname", "sex"] as const)
      if (!isText(p[k])) bad(p.id, `${p.id}: ${k} is not text.`);
    if (!isText(p.notes) && !isNoteList(p.notes))
      bad(p.id, `${p.id}: notes is neither text nor a list of notes.`);
    for (const k of ["born", "died"] as const) {
      if (!isWhen(p[k])) bad(p.id, `${p.id}: ${k} is not a date and place.`);
      else if (!isDate(p[k]?.date))
        bad(
          `${p.id}.${k}.date`,
          `${p.id}: the ${k === "born" ? "birth" : "death"} date '${p[k]?.date}' is not a date.`,
        );
    }
    if (p.living != null && typeof p.living !== "boolean")
      bad(p.id, `${p.id}: living is not yes or no.`);
    if (p.sources !== undefined && !isList(p.sources))
      bad(p.id, `${p.id}: sources is not a list of ids.`);
    if (!isCites(p.cites)) bad(p.id, `${p.id}: cites is not a map of fields to source ids.`);
    const aka = akaProblem(p.name, p.aka);
    if (aka) bad(p.id, `${p.id}: ${aka}.`);
  }
  for (const u of doc.unions) {
    if (!isList(u.partners) || !isList(u.children))
      bad(u.id, `${u.id}: partners and children must be lists of ids.`);
    if (!isWhen(u.married)) bad(u.id, `${u.id}: married is not a date and place.`);
    if (!isCites(u.cites)) bad(u.id, `${u.id}: cites is not a map of fields to source ids.`);
  }
  for (const s of doc.sources)
    if (typeof s.kind !== "string" || !s.kind) bad(s.id, `Source ${s.id} has no kind.`);
  for (const c of doc.collections ?? []) {
    if (typeof c.title !== "string" || !c.title.trim())
      bad(c.id, `Collection ${c.id} has no name.`);
    if (!KINDS.has(c.kind)) bad(c.id, `Collection ${c.id}: kind must be household, branch or set.`);
    if (c.members !== undefined && !isList(c.members))
      bad(c.id, `Collection ${c.id}: members is not a list of ids.`);
  }
  return out.length === 0;
}

export function check(doc: TreeDoc, before: TreeDoc | null = null): Reason[] {
  const out: Reason[] = [];
  if (!schema(doc, out)) return out;
  const people = new Map(doc.people.map((p) => [p.id, p]));
  const name = (id: string) => people.get(id)?.name || id;

  const seen = new Map<string, string>();
  for (const [what, list] of [
    ["person", doc.people],
    ["union", doc.unions],
    ["source", doc.sources],
    ["collection", doc.collections ?? []],
  ] as const) {
    for (const r of list) {
      const other = seen.get(r.id);
      if (other)
        out.push({
          rule: "unique",
          path: r.id,
          message: `The id ${r.id} names both a ${other} and a ${what}.`,
        });
      else seen.set(r.id, what);
    }
  }

  const resolved = (u: Union) => [...u.partners, ...u.children].every((id) => people.has(id));
  for (const u of doc.unions) {
    for (const id of [...u.partners, ...u.children])
      if (!people.has(id))
        out.push({
          rule: "resolve",
          path: u.id,
          message: `Union ${u.id} names ${id}, who is not in the tree.`,
        });
  }

  for (const u of doc.unions) {
    if (u.partners.length === 0)
      out.push({
        rule: "dangling",
        path: u.id,
        message: `Union ${u.id} has no partner. A union needs at least one parent or partner.`,
      });
    if (new Set(u.partners).size !== u.partners.length)
      out.push({
        rule: "dangling",
        path: u.id,
        message: `Union ${u.id} names the same partner twice.`,
      });
    if (new Set(u.children).size !== u.children.length)
      out.push({
        rule: "dangling",
        path: u.id,
        message: `Union ${u.id} names the same child twice.`,
      });
    for (const id of u.partners)
      if (u.children.includes(id))
        out.push({
          rule: "dangling",
          path: u.id,
          message: `${name(id)} is both a partner and a child in union ${u.id}.`,
        });
  }

  const parentsUnion = new Map<string, string>();
  for (const u of doc.unions) {
    for (const c of new Set(u.children)) {
      const was = parentsUnion.get(c);
      if (was)
        out.push({
          rule: "birth",
          path: c,
          message:
            `${name(c)} is a child of both ${was} and ${u.id}. ` + "A person has one birth family.",
        });
      else parentsUnion.set(c, u.id);
    }
  }

  const kids = new Map<string, string[]>();
  for (const u of doc.unions)
    for (const p of u.partners) kids.set(p, [...(kids.get(p) ?? []), ...u.children]);
  const state = new Map<string, 1 | 2>();
  const cyclic = new Set<string>();
  const walk = (id: string): void => {
    state.set(id, 1);
    for (const c of kids.get(id) ?? []) {
      if (state.get(c) === 1) cyclic.add(c);
      else if (!state.has(c)) walk(c);
    }
    state.set(id, 2);
  };
  for (const p of doc.people) if (!state.has(p.id)) walk(p.id);
  for (const id of cyclic)
    out.push({ rule: "cycle", path: id, message: `${name(id)} would be their own ancestor.` });

  if (doc.people.length && doc.unions.every(resolved)) {
    const root = doc.root && people.has(doc.root) ? doc.root : doc.people[0]!.id;
    const joined = new Map<string, string[]>();
    for (const u of doc.unions) {
      const all = [...u.partners, ...u.children];
      for (const id of all) joined.set(id, [...(joined.get(id) ?? []), ...all]);
    }
    const reached = new Set([root]);
    const queue = [root];
    while (queue.length)
      for (const q of joined.get(queue.shift()!) ?? [])
        if (!reached.has(q)) (reached.add(q), queue.push(q));
    for (const p of doc.people)
      if (!reached.has(p.id))
        out.push({
          rule: "orphan",
          path: p.id,
          message:
            `${name(p.id)} would float free of the tree: ` +
            `no union joins them to ${name(root)}'s family. ` +
            "Choose their parents, a child or a partner.",
        });
  }

  for (const p of doc.people) {
    const born = yearOf(p.born?.date);
    const died = yearOf(p.died?.date);
    if (born != null && died != null && died < born)
      out.push({
        rule: "dates",
        path: p.id,
        message: `${name(p.id)} would die (${died}) before being born (${born}).`,
      });
  }

  const sources = new Set(doc.sources.map((s) => s.id));
  const was = new Map((before?.people ?? []).map((p) => [p.id, p]));
  const wasUnion = new Map((before?.unions ?? []).map((u) => [u.id, u]));
  const citesOk = (id: string, record: object, cites: Cites | undefined) => {
    for (const [field, ids] of Object.entries(cites ?? {})) {
      if (!present(fieldOf(record, field)))
        out.push({
          rule: "cites",
          path: `${id}.${field}`,
          message: `${name(id)}: a cite names ${field}, which ${id} does not carry.`,
        });
      for (const s of ids)
        if (!sources.has(s))
          out.push({
            rule: "cites",
            path: `${id}.${field}`,
            message: `${name(id)}: ${field} cites ${s}, which is not a source.`,
          });
    }
  };
  for (const p of doc.people) {
    citesOk(p.id, p, p.cites);
    if (!before) continue;
    const old = was.get(p.id);
    if (Array.isArray(p.notes)) {
      const had = Array.isArray(old?.notes) ? old.notes.length : 0;
      p.notes.slice(had).forEach((n, i) => {
        const at = `${p.id}.notes.${had + i}`;
        if (!n.cites?.length)
          out.push({
            rule: "cites",
            path: at,
            message: `${name(p.id)}: a new note names no source.`,
          });
        for (const id of n.cites ?? [])
          if (!sources.has(id))
            out.push({
              rule: "cites",
              path: at,
              message: `${name(p.id)}: a note cites ${id}, which is not a source.`,
            });
      });
    }
    for (const field of PERSON_FIELDS) {
      const now = fieldOf(p, field);
      if (field === "notes" && Array.isArray(now)) continue;
      if (!present(now) || (old && same(now, fieldOf(old, field)))) continue;
      if (!p.cites?.[field]?.length)
        out.push({
          rule: "cites",
          path: `${p.id}.${field}`,
          message: `${name(p.id)}: ${field} is new or changed and names no source.`,
        });
    }
  }
  for (const u of doc.unions) {
    citesOk(u.id, u, u.cites);
    if (!before) continue;
    const old = wasUnion.get(u.id);
    for (const field of ["partners", "children"] as const) {
      const added = u[field].filter((id) => !old?.[field].includes(id));
      if (added.length && !u.cites?.[field]?.length)
        out.push({
          rule: "cites",
          path: `${u.id}.${field}`,
          message: `Union ${u.id}: new ${field} name no source.`,
        });
    }
  }

  const jack = /(^|[^A-Za-z])Jack([^A-Za-z]|$)/;
  const title = (f: string) => f[0]!.toUpperCase() + f.slice(1);
  for (const p of doc.people) {
    if (p.given && /^jack$/i.test(p.given.trim()))
      out.push({
        rule: "john",
        path: `${p.id}.given`,
        message: "Jack is a nickname here. Put John in Given and Jack in Nickname.",
        fix: { given: "John", nickname: "Jack" },
      });
    for (const field of ["given", "middle", "family", "maiden"] as const) {
      if (field === "given" && /^jack$/i.test(p.given?.trim() ?? "")) continue;
      if (p[field] && jack.test(p[field]!))
        out.push({
          rule: "john",
          path: `${p.id}.${field}`,
          message: `${name(p.id)}: Jack belongs in Nickname, not in ${title(field)}.`,
        });
    }
    const bare = (p.name ?? "").replace(/'[^']*'/g, "");
    const derived = /^jack$/i.test(p.given?.trim() ?? "");
    if (!derived && (jack.test(bare) || (/'Jack'/.test(p.name ?? "") && p.nickname !== "Jack")))
      out.push({
        rule: "john",
        path: `${p.id}.name`,
        message: `${name(p.id)}: the name says Jack where the nickname does not.`,
      });
  }

  for (const c of doc.collections ?? []) {
    const label = `Collection '${c.title}'`;
    if (c.kind === "branch") {
      if (!c.root || !people.has(c.root))
        out.push({
          rule: "collections",
          path: c.id,
          message: `${label} is a branch with no root person in the tree.`,
        });
      if (c.members?.length)
        out.push({
          rule: "collections",
          path: c.id,
          message: `${label} is a branch: it names a root, not members.`,
        });
      continue;
    }
    const members = c.members ?? [];
    if (members.length === 0)
      out.push({ rule: "collections", path: c.id, message: `${label} has nobody in it.` });
    if (new Set(members).size !== members.length)
      out.push({ rule: "collections", path: c.id, message: `${label} names someone twice.` });
    for (const id of members)
      if (!people.has(id))
        out.push({
          rule: "collections",
          path: c.id,
          message: `${label} names ${id}, who is not in the tree.`,
        });
  }
  return out;
}
