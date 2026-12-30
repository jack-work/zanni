#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const EVENTS = ["born", "died", "married"];
const KINDS = {
  people: {
    texts: ["name", "given", "middle", "nickname", "family", "maiden", "sex"],
    plain: ["living", "confidence"],
    events: ["born", "died"],
    lists: ["sources"],
  },
  unions: { texts: [], plain: [], events: ["married"], lists: ["partners", "children", "sources"] },
  sources: { texts: ["kind", "ref", "note", "where", "by", "date"], plain: [], events: [], lists: [] },
  collections: { texts: ["title", "kind", "root", "note"], plain: [], events: [], lists: ["members"] },
};
const NOTE = ["text", "by", "date"];
const FORM_SOURCE = "family-form";

const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const empty = (v) => v == null || v === "" || (Array.isArray(v) && v.length === 0) || (isObj(v) && Object.keys(v).length === 0);
const filled = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => !empty(v)));
const ordered = (ids) => Object.fromEntries(ids.map((id, order) => [id, { order }]));

function sorted(map) {
  const at = ([, v]) => (typeof v?.order === "number" ? v.order : Infinity);
  return Object.entries(map ?? {}).sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
}

const idsIn = (v) => (Array.isArray(v) ? v : sorted(v).map(([id]) => id));

function known(record, keys, where) {
  const strange = Object.keys(record).find((k) => !keys.includes(k));
  if (strange !== undefined) throw new Error(`${where} carries a field the form does not hold: ${strange}`);
}

const citesTo = (cites) => Object.fromEntries(Object.entries(cites ?? {}).map(([field, ids]) => [field, ordered(ids)]));
const citesFrom = (cites) => filled(Object.fromEntries(Object.entries(cites ?? {}).map(([field, ids]) => [field, idsIn(ids)])));

function notesTo(notes) {
  if (typeof notes === "string") return { n0: { text: notes, order: 0, plain: true } };
  return Object.fromEntries((notes ?? []).map((note, order) => {
    known(note, [...NOTE, "cites"], "a note");
    return ["n" + order, filled({ ...note, cites: ordered(note.cites ?? []), order })];
  }));
}

function notesFrom(notes) {
  if (typeof notes === "string") return notes;
  const list = Array.isArray(notes) ? notes : sorted(notes).map(([, note]) => note);
  if (list.length === 1 && list[0].plain) return list[0].text;
  return list.map((note) => filled({ ...Object.fromEntries(NOTE.map((k) => [k, note[k]])), cites: idsIn(note.cites) }));
}

export function toForm(doc, copied) {
  known(doc, ["version", "root", ...Object.keys(KINDS)], "the tree");
  const form = { family_tree: 1, version: doc.version, ...(doc.root && { root: doc.root }), ...(copied && { copied }) };
  for (const [kind, { texts, plain, events, lists }] of Object.entries(KINDS)) {
    form[kind] = Object.fromEntries((doc[kind] ?? []).map((r, order) => {
      known(r, ["id", ...texts, ...plain, ...events, ...lists, "cites", ...(kind === "people" ? ["notes", "aka"] : [])], "a record of " + kind);
      for (const e of events) if (isObj(r[e])) known(r[e], ["date", "place"], "an event");
      const { id, ...rest } = r;
      return [id, filled({
        ...rest,
        order,
        ...Object.fromEntries(events.map((e) => [e, filled(r[e] ?? {})])),
        ...Object.fromEntries(lists.map((l) => [l, ordered(r[l] ?? [])])),
        cites: citesTo(r.cites),
        ...(kind === "people" && {
          notes: notesTo(r.notes),
          aka: Object.fromEntries((r.aka ?? []).map((a, i) => ["a" + i, { ...a, order: i }])),
        }),
      })];
    }));
  }
  return form;
}

function holds(record, field) {
  const [head, ...rest] = field.split(".");
  const value = record[head];
  if (empty(value)) return false;
  return rest.length === 0 || (isObj(value) && !empty(value[rest.join(".")]));
}

function recordFrom(kind, id, v, exists) {
  const { texts, plain, events, lists } = KINDS[kind];
  const refs = (l) => idsIn(v[l]).filter((one) => l === "sources" ? exists.sources(one) : exists.people(one));
  const record = filled({
    id,
    ...Object.fromEntries([...texts, ...plain].map((k) => [k, v[k]])),
    ...Object.fromEntries(events.map((e) => [e, filled(v[e] ?? {})])),
    ...(kind === "people" && {
      aka: (Array.isArray(v.aka) ? v.aka : sorted(v.aka).map(([, a]) => a)).map(({ name, source }) => ({ name, source })),
      notes: notesFrom(v.notes),
    }),
  });
  for (const l of lists) {
    const ids = refs(l);
    if (kind === "unions" && l !== "sources") record[l] = ids;
    else if (ids.length > 0) record[l] = ids;
  }
  const cites = Object.fromEntries(Object.entries(citesFrom(v.cites)).filter(([field]) => holds(record, field)));
  const sure = Object.fromEntries(Object.entries(v.confidence ?? {}).filter(([field]) => holds(record, field)));
  delete record.confidence;
  return { ...record, ...filled({ cites, confidence: sure }) };
}

const canon = (v) => JSON.stringify(v, (_, x) => (isObj(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

function leavesOf(record) {
  const out = new Map();
  for (const [field, value] of Object.entries(record ?? {})) {
    if (["id", "cites", "confidence", "sources"].includes(field) || empty(value)) continue;
    if (EVENTS.includes(field)) for (const [part, v] of Object.entries(value)) !empty(v) && out.set(field + "." + part, canon(v));
    else out.set(field, canon(field === "partners" || field === "children" ? [...value].sort() : value));
  }
  return out;
}

function citeChanges(doc, base, source) {
  let changes = 0;
  for (const kind of ["people", "unions"]) {
    const before = new Map((base[kind] ?? []).map((r) => [r.id, r]));
    for (const r of doc[kind]) {
      const was = before.get(r.id);
      const old = leavesOf(was);
      for (const [field, value] of leavesOf(r)) {
        if (old.get(field) === value || (kind === "people" && field === "name")) continue;
        changes++;
        if (field === "notes" && Array.isArray(r.notes)) {
          const kept = new Set((Array.isArray(was?.notes) ? was.notes : []).map(canon));
          r.notes = r.notes.map((note) => (kept.has(canon(note)) ? note : { ...note, cites: [...(note.cites ?? []), source.id] }));
        } else {
          const cited = r.cites?.[field] ?? [];
          r.cites = { ...r.cites, [field]: [...cited, source.id] };
        }
      }
    }
  }
  if (changes > 0) doc.sources = [...doc.sources, source];
  return changes;
}

export function toTree(form, { base, ref, at } = {}) {
  const exists = { people: (id) => isObj(form.people?.[id]), sources: (id) => isObj(form.sources?.[id]) };
  const list = (kind) => sorted(form[kind]).map(([id, v]) => recordFrom(kind, id, v, exists));
  const unions = list("unions").filter((u) => u.partners.length > 0);
  const all = list("collections");
  const collections = all.filter((c) => (c.kind === "branch" ? exists.people(c.root) : c.members?.length > 0));
  const doc = {
    version: form.version ?? 1,
    ...(exists.people(form.root) && { root: form.root }),
    people: list("people"),
    unions,
    sources: list("sources"),
    ...(collections.length > 0 && { collections }),
  };
  const taken = new Set(doc.sources.map((s) => s.id));
  let id = FORM_SOURCE;
  for (let n = 2; taken.has(id); n++) id = FORM_SOURCE + "-" + n;
  const source = filled({ id, kind: "family form", ref, date: at });
  const changes = base ? citeChanges(doc, base, source) : 0;
  return { doc, changes, dropped: all.length - collections.length };
}

export const same = (a, b) => {
  const bare = (v) => (Array.isArray(v) ? v.map(bare) : isObj(v) ? filled(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, bare(x)]))) : v);
  return canon(bare(a)) === canon(bare(b));
};

function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { base: { type: "string" }, ref: { type: "string" }, out: { type: "string" } } });
  const [way, from] = positionals;
  if (!["to-form", "to-tree"].includes(way) || !from || !values.out) {
    process.stderr.write("usage: family-form.mjs to-form TREE.json --out FORM.json\n       family-form.mjs to-tree FORM.json --out TREE.json [--base TREE.json] [--ref @form]\n");
    process.exit(2);
  }
  const read = (path) => JSON.parse(readFileSync(path, "utf8"));
  const input = read(from);
  const { doc, changes, dropped } = way === "to-form" ? { doc: toForm(input) } : toTree(input, { base: values.base && read(values.base), ref: values.ref, at: new Date().toISOString().slice(0, 10) });
  writeFileSync(values.out, JSON.stringify(doc, null, 1), { mode: 0o600 });
  const count = (kind) => Object.keys(doc[kind] ?? {}).length;
  const back = way === "to-form" ? { same: same(toTree(doc).doc, input) } : { changes, dropped };
  console.log(JSON.stringify({ people: count("people"), unions: count("unions"), sources: count("sources"), collections: count("collections"), ...back }));
}
if (process.argv[1] === import.meta.filename) main();
