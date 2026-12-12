import type { Cite, Collection, Edit, Names, Person, Reason, TreeDoc, Union } from "./model";
import { NAME_FIELDS, nameOf } from "./model";

export interface Applied {
  doc: TreeDoc;
  subject: string;
  diff: string;
  reasons: Reason[];
}

export interface Who {
  user: string;
  date: string;
}

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function nextId(doc: TreeDoc, prefix: string): string {
  const taken = new Set([
    ...doc.people.map((r) => r.id),
    ...doc.unions.map((r) => r.id),
    ...doc.sources.map((r) => r.id),
    ...(doc.collections ?? []).map((r) => r.id),
  ]);
  let n = 1;
  for (const id of taken) {
    const m = new RegExp(`^${prefix}(\\d+)$`).exec(id);
    if (m) n = Math.max(n, Number(m[1]) + 1);
  }
  while (taken.has(prefix + n)) n++;
  return prefix + n;
}

export const KNOWN_KIND = "family knowledge";

function citeTo(doc: TreeDoc, cite: Cite, who: Who): { id: string; added: string | null } {
  if ("source" in cite) return { id: cite.source, added: null };
  if ("known" in cite) {
    const ref = `${who.user}, ${who.date}`;
    const had = doc.sources.find((s) => s.kind === KNOWN_KIND && s.ref === ref);
    if (had) return { id: had.id, added: null };
    const id = nextId(doc, "s");
    doc.sources.push({ id, kind: KNOWN_KIND, ref, note: `${who.user}'s own word, ${who.date}` });
    return { id, added: `${id} ${KNOWN_KIND}` };
  }
  const id = nextId(doc, "s");
  doc.sources.push({
    id,
    kind: cite.create.kind,
    ref: cite.create.ref,
    note: cite.create.note ?? null,
  });
  return { id, added: `${id} ${cite.create.kind}` };
}

function citeField(record: { cites?: Record<string, string[]> }, field: string, source: string) {
  const cites = (record.cites ??= {});
  const list = (cites[field] ??= []);
  if (!list.includes(source)) list.push(source);
}

const show = (v: string | null | undefined) => (v ? v : "(none)");
const label = (doc: TreeDoc, id: string) => doc.people.find((p) => p.id === id)?.name || id;
const names = (doc: TreeDoc, ids: readonly string[]) =>
  ids.map((id) => label(doc, id)).join(" and ") || "nobody";

function setNames(p: Person, set: Names, source: string): string[] {
  const changed: string[] = [];
  for (const field of NAME_FIELDS) {
    if (!(field in set)) continue;
    const now = set[field]?.trim() || null;
    if ((p[field] ?? null) === now) continue;
    changed.push(`${field}: ${show(p[field])} → ${show(now)}`);
    p[field] = now;
    if (now) citeField(p, field, source);
    else if (p.cites) delete p.cites[field];
  }
  if (changed.length) {
    p.name = nameOf(p);
    citeField(p, "name", source);
  }
  return changed;
}

function blank(id: string): Person {
  return {
    id,
    name: null,
    given: null,
    middle: null,
    family: null,
    maiden: null,
    nickname: null,
    sex: null,
    born: { date: null, place: null },
    died: { date: null, place: null },
    living: null,
    notes: null,
    sources: [],
  };
}

const refuse = (
  doc: TreeDoc,
  at: string,
  message: string,
  rule: Reason["rule"] = "apply",
): Applied => ({
  doc,
  subject: "",
  diff: "",
  reasons: [{ rule, path: at, message }],
});

export function apply(start: TreeDoc, edit: Edit, who: Who): Applied {
  const doc = copy(start);
  const person = (id: string) => doc.people.find((p) => p.id === id);
  const union = (id: string) => doc.unions.find((u) => u.id === id);
  const parts: string[] = [];
  const done = (subject: string): Applied => ({
    doc,
    subject,
    diff: parts.join(" · "),
    reasons: [],
  });

  switch (edit.on) {
    case "person": {
      if (edit.op === "create") {
        const id = nextId(doc, "p");
        const p = blank(id);
        doc.people.push(p);
        const cite = citeTo(doc, edit.cite, who);
        setNames(p, edit.names, cite.id);
        if (!p.name) p.name = nameOf(p);
        parts.push(`people: + ${p.name}`);
        let tie = "joined to nobody";
        if (edit.join && "childOf" in edit.join) {
          const u = union(edit.join.childOf);
          if (!u)
            return refuse(start, edit.join.childOf, `There is no union ${edit.join.childOf}.`);
          u.children.push(id);
          citeField(u, "children", cite.id);
          tie = `child of ${names(doc, u.partners)}`;
          parts.push(`${u.id} children: + ${p.name}`);
        } else if (edit.join && "partnerOf" in edit.join) {
          const with_ = edit.join.partnerOf;
          if (!person(with_)) return refuse(start, with_, `There is no person ${with_}.`);
          const u: Union = {
            id: nextId(doc, "u"),
            partners: [with_, id],
            children: [],
            married: { date: null, place: null },
            sources: [],
          };
          citeField(u, "partners", cite.id);
          doc.unions.push(u);
          tie = `partner of ${label(doc, with_)}`;
          parts.push(`unions: + ${u.id}`);
        } else if (edit.join && "parentOf" in edit.join) {
          const child = edit.join.parentOf;
          if (!person(child)) return refuse(start, child, `There is no person ${child}.`);
          const birth = doc.unions.find((x) => x.children.includes(child));
          if (birth && birth.partners.length >= 2)
            return refuse(start, child, `${label(start, child)} already has two parents.`);
          if (birth) {
            birth.partners.push(id);
            citeField(birth, "partners", cite.id);
            parts.push(`${birth.id} partners: + ${p.name}`);
          } else {
            const u: Union = {
              id: nextId(doc, "u"),
              partners: [id],
              children: [child],
              married: { date: null, place: null },
              sources: [],
            };
            citeField(u, "partners", cite.id);
            citeField(u, "children", cite.id);
            doc.unions.push(u);
            parts.push(`unions: + ${u.id}`);
          }
          tie = `parent of ${label(doc, child)}`;
        }
        if (cite.added) parts.push(`sources: + ${cite.added}`);
        return done(`New person: ${p.name}, ${tie}`);
      }
      const p = person(edit.id);
      if (!p) return refuse(start, edit.id, `There is no person ${edit.id} in the tree.`);
      if (edit.op === "change") {
        const cite = citeTo(doc, edit.cite, who);
        const changed = setNames(p, edit.set, cite.id);
        if (!changed.length) return refuse(start, edit.id, "Nothing changed.");
        parts.push(...changed);
        if (cite.added) parts.push(`sources: + ${cite.added}`);
        const said = NAME_FIELDS.filter(
          (f) =>
            f in edit.set &&
            (start.people.find((q) => q.id === p.id)?.[f] ?? null) !== (p[f] ?? null),
        )
          .map((f) => `${f} ${show(p[f])}`)
          .join(", ");
        return done(`${label(start, p.id)}: ${said}`);
      }
      if (edit.op === "note") {
        const text = edit.text.trim();
        if (!text) return refuse(start, edit.id, "The note is empty.");
        const cite = citeTo(doc, edit.cite, who);
        if (Array.isArray(p.notes)) {
          p.notes.push({ text, cites: [cite.id], by: who.user, date: who.date });
          parts.push("notes: + 1 note");
        } else {
          p.notes = p.notes ? `${p.notes}\n\n${text}` : text;
          citeField(p, "notes", cite.id);
          parts.push("notes: + 1 paragraph");
        }
        if (cite.added) parts.push(`sources: + ${cite.added}`);
        return done(`${label(start, p.id)}: note added`);
      }
      const unions = doc.unions.filter(
        (u) => u.partners.includes(p.id) || u.children.includes(p.id),
      );
      const collections = (doc.collections ?? []).filter(
        (c) => c.members?.includes(p.id) || c.root === p.id,
      );
      const named = [...unions.map((u) => u.id), ...collections.map((c) => c.id)];
      if (named.length && !edit.cascade)
        return refuse(
          start,
          p.id,
          `${label(start, p.id)} is still named in ${named.join(", ")}. ` +
            "Remove them there too, or keep them.",
          "removal",
        );
      doc.people = doc.people.filter((q) => q.id !== p.id);
      for (const u of unions) {
        u.partners = u.partners.filter((id) => id !== p.id);
        u.children = u.children.filter((id) => id !== p.id);
      }
      const emptied = unions
        .filter((u) => u.partners.length === 0 && u.children.length === 0)
        .map((u) => u.id);
      doc.unions = doc.unions.filter((u) => !emptied.includes(u.id));
      for (const c of collections) {
        if (c.root === p.id) delete c.root;
        if (c.members) c.members = c.members.filter((id) => id !== p.id);
      }
      parts.push(`people: − ${label(start, p.id)}`);
      if (named.length) parts.push(`also from ${named.join(", ")}`);
      return done(
        `Removed ${label(start, p.id)}${named.length ? `, and from ${named.join(", ")}` : ""}`,
      );
    }
    case "union": {
      if (edit.op === "remove") {
        if (!union(edit.id)) return refuse(start, edit.id, `There is no union ${edit.id}.`);
        doc.unions = doc.unions.filter((u) => u.id !== edit.id);
        parts.push(`unions: − ${edit.id}`);
        return done(`Removed union ${edit.id}`);
      }
      const cite = citeTo(doc, edit.cite, who);
      let u: Union;
      if (edit.op === "create") {
        u = {
          id: nextId(doc, "u"),
          partners: [],
          children: [],
          married: { date: null, place: null },
          sources: [],
        };
        doc.unions.push(u);
        parts.push(`unions: + ${u.id}`);
      } else {
        const had = union(edit.id);
        if (!had) return refuse(start, edit.id, `There is no union ${edit.id}.`);
        u = had;
      }
      for (const field of ["partners", "children"] as const) {
        const next = edit[field];
        const added = next.filter((id) => !u[field].includes(id));
        const gone = u[field].filter((id) => !next.includes(id));
        if (added.length) parts.push(`${field}: + ${names(doc, added)}`);
        if (gone.length) parts.push(`${field}: − ${names(doc, gone)}`);
        u[field] = [...next];
        if (added.length) citeField(u, field, cite.id);
      }
      if (cite.added) parts.push(`sources: + ${cite.added}`);
      return done(
        `Union ${u.id}: ${names(doc, u.partners)}` +
          (u.children.length ? `, children ${names(doc, u.children)}` : ""),
      );
    }
    case "collection": {
      if (edit.op === "remove") {
        const c = (doc.collections ?? []).find((x) => x.id === edit.id);
        if (!c) return refuse(start, edit.id, `There is no collection ${edit.id}.`);
        doc.collections = (doc.collections ?? []).filter((x) => x.id !== edit.id);
        parts.push(`collections: − ${c.id}`);
        return done(`Removed collection '${c.title}'`);
      }
      const c: Collection = { id: nextId(doc, "c"), title: edit.title.trim(), kind: edit.kind };
      if (edit.kind === "branch") {
        if (edit.root) c.root = edit.root;
      } else c.members = [...edit.members];
      (doc.collections ??= []).push(c);
      const size =
        c.kind === "branch"
          ? `branch of ${label(doc, c.root ?? "")}`
          : `${c.kind}, ${c.members?.length ?? 0} people`;
      parts.push(`collections: + ${c.id} ${size}`);
      return done(`Collection '${c.title}': ${size}`);
    }
  }
}

export function revertOf(
  now: TreeDoc,
  was: TreeDoc,
  became: TreeDoc,
): { doc: TreeDoc; clash: string | null } {
  const doc = copy(now);
  const kinds = ["people", "unions", "sources", "collections"] as const;
  for (const kind of kinds) {
    const before = new Map(((was[kind] ?? []) as { id: string }[]).map((r) => [r.id, r]));
    const after = new Map(((became[kind] ?? []) as { id: string }[]).map((r) => [r.id, r]));
    const list = [...((doc[kind] ?? []) as { id: string }[])];
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const b = before.get(id);
      const a = after.get(id);
      if (JSON.stringify(a) === JSON.stringify(b)) continue;
      const i = list.findIndex((r) => r.id === id);
      const current = i >= 0 ? list[i] : undefined;
      if (JSON.stringify(current) !== JSON.stringify(a)) return { doc: now, clash: id };
      if (b && i >= 0) list[i] = copy(b);
      else if (b) list.push(copy(b));
      else list.splice(i, 1);
    }
    (doc as unknown as Record<string, unknown>)[kind] = list;
  }
  if (!was.collections && doc.collections?.length === 0) delete doc.collections;
  return { doc, clash: null };
}
