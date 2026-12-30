import { applyRoot, getAt, type Json, type JsonObject } from "figaro-forms";
import {
  canBeDrawn,
  newKinId,
  obj,
  OLDER,
  patchOf,
  UNDRAWN,
  type KinChange,
  type Write,
} from "./family-acts";

export type BitKind = "aka" | "notes" | "sources";
export type Words = Readonly<Record<string, string>>;

export interface BitField {
  readonly key: string;
  readonly label: string;
  readonly most: number;
  readonly need?: boolean;
  readonly long?: boolean;
}

export const BITS: Record<
  BitKind,
  {
    readonly title: string;
    readonly add: string;
    readonly one: string;
    readonly fields: readonly BitField[];
  }
> = {
  aka: {
    title: "Also known as",
    add: "Add a spelling",
    one: "a spelling",
    fields: [
      { key: "name", label: "Spelling", most: 80, need: true },
      { key: "source", label: "Where it stands", most: 120, need: true },
    ],
  },
  notes: {
    title: "Notes",
    add: "Add a note",
    one: "a note",
    fields: [{ key: "text", label: "Note", most: 20_000, need: true, long: true }],
  },
  sources: {
    title: "Sources",
    add: "Add a source",
    one: "a source",
    fields: [
      { key: "kind", label: "What it is", most: 200, need: true },
      { key: "ref", label: "Where to find it", most: 2000 },
      { key: "note", label: "What it says", most: 20_000, long: true },
    ],
  },
};

const SPELLINGS_MOST = 20;

export interface Bit {
  readonly id: string;
  readonly words: Words;
  readonly by: string;
  readonly date: string;
  readonly others: number;
}

function asMap(v: unknown, kind: BitKind): JsonObject {
  const at = (i: number) => kind[0] + String(i);
  if (typeof v === "string") return v.trim() ? { [at(0)]: { text: v, order: 0 } } : {};
  if (!Array.isArray(v)) return obj(v);
  if (kind === "sources") {
    return Object.fromEntries(v.filter((id) => typeof id === "string").map((id) => [id, true]));
  }
  return Object.fromEntries(v.map((one, order) => [at(order), { ...obj(one), order }]));
}

const isMap = (v: unknown): boolean =>
  v === undefined || (typeof v === "object" && v !== null && !Array.isArray(v));

const orderOf = (v: Json | undefined): number => {
  const { order } = obj(v);
  return typeof order === "number" ? order : Infinity;
};

const text = (v: unknown): string => (typeof v === "string" ? v : "");

const linksTo = (root: JsonObject, id: string): number =>
  Object.values(obj(root.people)).filter((p) =>
    Object.hasOwn(asMap(obj(p).sources, "sources"), id),
  ).length;

function wordsOf(kind: BitKind, v: Json | undefined): Words {
  return Object.fromEntries(BITS[kind].fields.map((f) => [f.key, text(obj(v)[f.key])]));
}

export function bitsIn(root: JsonObject, person: string, kind: BitKind): readonly Bit[] {
  const own = asMap(obj(obj(root.people)[person])[kind], kind);
  const known = obj(root.sources);
  return Object.keys(own)
    .map((id) => {
      const v = kind === "sources" ? known[id] : own[id];
      return {
        id,
        words: wordsOf(kind, v),
        by: text(obj(v).by),
        date: text(obj(v).date),
        others: kind === "sources" ? linksTo(root, id) - 1 : 0,
        order: orderOf(v),
      };
    })
    .sort((a, b) => (a.order === b.order ? 0 : a.order - b.order));
}

export function freeSources(root: JsonObject, person: string): readonly Bit[] {
  const own = asMap(obj(obj(root.people)[person]).sources, "sources");
  return Object.entries(obj(root.sources))
    .filter(([id]) => !Object.hasOwn(own, id))
    .map(([id, v]) => ({
      id,
      words: wordsOf("sources", v),
      by: "",
      date: "",
      others: linksTo(root, id),
    }));
}

const clean = (words: Words): Words =>
  Object.fromEntries(Object.entries(words).map(([k, v]) => [k, v.trim().normalize("NFC")]));

function wrongIn(root: JsonObject, person: string, kind: BitKind, id: string, words: Words) {
  for (const f of BITS[kind].fields) {
    const said = words[f.key] ?? "";
    if (f.need && !said) return "Fill in: " + f.label + ".";
    if ([...said].length > f.most) {
      return f.label + " is too long, at most " + f.most + " characters.";
    }
  }
  if (kind !== "aka") return "";
  if (words.name === text(obj(obj(root.people)[person]).name).trim()) {
    return "That is the name itself.";
  }
  const rest = bitsIn(root, person, kind).filter((b) => b.id !== id);
  if (rest.some((b) => b.words.name === words.name)) return "This spelling is listed already.";
  return rest.length >= SPELLINGS_MOST ? "More than " + SPELLINGS_MOST + " are not kept." : "";
}

function changed(root: JsonObject, writes: readonly Write[], person: string): KinChange {
  const patch = patchOf(root, writes);
  if (!patch || !canBeDrawn(applyRoot(patch, root))) return { why: UNDRAWN };
  return { patch, person };
}

const nextOrder = (map: JsonObject): number =>
  Object.values(map).reduce<number>((most, v) => {
    const at = orderOf(v);
    return at === Infinity ? most : Math.max(most, at + 1);
  }, 0);

export interface Given {
  readonly person: string;
  readonly kind: BitKind;
  readonly id?: string;
  readonly words: Words;
  readonly me: string;
}

export function saveBit(
  root: JsonObject,
  given: Given,
  makeId = newKinId,
  at = new Date().toISOString(),
): KinChange {
  const { person, kind, id } = given;
  const record = obj(root.people)[person];
  if (record === undefined) return { why: "This person is not in the tree any more." };
  const words = clean(given.words);
  const why = wrongIn(root, person, kind, id ?? "", words);
  if (why) return { why };
  const path = ["people", person, kind];
  const raw = obj(record)[kind];
  const own = asMap(raw, kind);
  if (id !== undefined && !Object.hasOwn(own, id)) return { why: "This was removed meanwhile." };
  const full = Object.fromEntries(Object.entries(words).filter(([, v]) => v !== ""));
  const place = kind === "sources" ? ["sources"] : path;
  if (id !== undefined && (kind === "sources" || isMap(raw))) {
    const was = getAt(root, [...place, id]);
    const writes = Object.entries(words)
      .filter(([k, v]) => text(obj(was)[k]) !== v)
      .map(([k, v]): Write => [[...place, id, k], v === "" ? undefined : v]);
    return changed(root, writes, person);
  }
  const key = id ?? makeId("u");
  if (kind === "sources") {
    const fresh = { ...full, order: nextOrder(obj(root.sources)) };
    const link: Write = isMap(raw) ? [[...path, key], true] : [path, { ...own, [key]: true }];
    return changed(root, [[["sources", key], fresh], link], person);
  }
  const signed = kind === "notes" && { date: at.slice(0, 10), ...(given.me && { by: given.me }) };
  const entry =
    id === undefined
      ? { ...full, ...signed, order: nextOrder(own) }
      : { ...obj(own[id]), ...full };
  return changed(
    root,
    [isMap(raw) ? [[...path, key], entry] : [path, { ...own, [key]: entry }]],
    person,
  );
}

export function linkSource(root: JsonObject, person: string, id: string): KinChange {
  if (!Object.hasOwn(obj(root.sources), id)) return { why: "This source is gone." };
  const path = ["people", person, "sources"];
  const raw = getAt(root, path);
  const own = asMap(raw, "sources");
  const link: Write = isMap(raw) ? [[...path, id], true] : [path, { ...own, [id]: true }];
  return changed(root, [link], person);
}

export function dropBit(
  root: JsonObject,
  person: string,
  kind: BitKind,
  id: string,
  makeId = newKinId,
  at = new Date().toISOString(),
): KinChange {
  const path = ["people", person, kind];
  const raw = getAt(root, path);
  const own = asMap(raw, kind);
  if (!Object.hasOwn(own, id)) return { why: "This was removed already." };
  const { [id]: gone, ...rest } = own;
  const bits: { path: string[]; value: Json }[] = [{ path: [...path, id], value: gone as Json }];
  const writes: Write[] = [isMap(raw) ? [[...path, id], undefined] : [path, rest]];
  if (kind === "sources") {
    for (const [field, by] of Object.entries(obj(obj(obj(root.people)[person]).cites))) {
      if (Array.isArray(by) && by.includes(id)) return { why: OLDER };
      if (!Object.hasOwn(obj(by), id)) continue;
      const cited = ["people", person, "cites", field, id];
      bits.push({ path: cited, value: obj(by)[id] as Json });
      writes.push([cited, undefined]);
    }
  }
  const said = bitsIn(root, person, kind).find((b) => b.id === id)?.words;
  const what = BITS[kind].one + " (" + short(said?.name ?? said?.text ?? said?.kind ?? "") + ")";
  writes.push([["removed", makeId("u")], { at, who: person, what, bits }]);
  return changed(root, writes, person);
}

const short = (words: string): string =>
  [...words].length > 40 ? [...words].slice(0, 39).join("") + "…" : words;
