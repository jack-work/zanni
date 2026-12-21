import { AKA } from "../../../bin/tree-site.mjs";

export const INDEX_PATH = "/trees/index.json";
export const LIMITS = {
  index: 64 * 1024,
  trees: 50,
  data: 5 * 1024 * 1024,
  label: 80,
} as const;

const ID = /^[a-z0-9-]{1,40}$/;
const HEX = /^[0-9a-f]{64}$/;
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

export type Privacy = "names-relations" | "living-detail";

export const livingDetailOf = (privacy: Privacy): boolean => privacy === "living-detail";

export interface TreeEntry {
  readonly id: string;
  readonly label: string;
  readonly data: string;
  readonly sha256: string;
  readonly version: 1;
  readonly updated: string;
  readonly editable: boolean;
  readonly privacy: Privacy;
}

export interface TreeIndex {
  readonly default: string;
  readonly generated: string;
  readonly trees: readonly TreeEntry[];
}

export interface TreeSource {
  index(): Promise<Uint8Array>;
  data(path: string): Promise<Uint8Array>;
}

export class TreeError extends Error {}

export class SignedOut extends TreeError {}

const LIST = {
  top: ["schema", "default", "generated", "trees"],
  entry: ["id", "label", "data", "sha256", "version", "updated", "editable", "privacy"],
} as const;

const isObject = (v: unknown): v is Record<string, unknown> =>
  v != null && typeof v === "object" && !Array.isArray(v);

const named = (key: string) => (/^[a-z_]{1,32}$/.test(key) ? key : "a field");

function strayKey(o: Record<string, unknown>, keys: readonly string[], where: string): void {
  const extra = Object.keys(o).find((k) => !keys.includes(k));
  if (extra != null) fail(`${where} carries a field the contract does not allow: ${named(extra)}`);
}

const fail = (msg: string): never => {
  throw new TreeError(msg);
};

const visible = (s: string) => [...s].length;

export function readIndex(bytes: Uint8Array): TreeIndex {
  if (bytes.byteLength > LIMITS.index) {
    fail(`the tree list is larger than ${LIMITS.index / 1024} KiB`);
  }
  let doc: unknown;
  try {
    doc = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    fail("the tree list is not valid JSON");
  }
  if (!isObject(doc)) fail("the tree list is not an object");
  const d = doc as Record<string, unknown>;
  strayKey(d, LIST.top, "the tree list");
  if (d.schema !== 1) fail("the tree list has an unknown schema");
  if (typeof d.generated !== "string" || !STAMP.test(d.generated)) {
    fail("the tree list has no valid generated time");
  }
  if (!Array.isArray(d.trees) || d.trees.length === 0) {
    fail("the tree list names no trees");
  }
  const raw = d.trees as unknown[];
  if (raw.length > LIMITS.trees) fail(`the tree list names more than ${LIMITS.trees} trees`);
  const seen = new Set<string>();
  const trees = raw.map((t): TreeEntry => {
    if (!isObject(t)) fail("a tree entry is not an object");
    const e = t as Record<string, unknown>;
    strayKey(e, LIST.entry, "a tree entry");
    if (typeof e.id !== "string" || !ID.test(e.id)) {
      fail("a tree id is not lowercase letters, digits and hyphens");
    }
    const id = e.id as string;
    if (seen.has(id)) fail(`two trees share the id ${id}`);
    seen.add(id);
    const label = e.label;
    if (typeof label !== "string" || !label.trim() || visible(label) > LIMITS.label) {
      fail(`tree ${id} has no usable label`);
    }
    if (typeof e.sha256 !== "string" || !HEX.test(e.sha256)) {
      fail(`tree ${id} has no valid hash`);
    }
    if (e.data !== `/trees/data/${id}.${e.sha256}.json`) {
      fail(`tree ${id} names an unexpected data path`);
    }
    if (e.version !== 1) fail(`tree ${id} has an unknown version`);
    if (typeof e.updated !== "string" || !STAMP.test(e.updated)) {
      fail(`tree ${id} has no valid updated time`);
    }
    if (typeof e.editable !== "boolean") {
      fail(`tree ${id} does not say whether it is editable`);
    }
    if (e.privacy !== "names-relations" && e.privacy !== "living-detail") {
      fail(`tree ${id} has an unknown privacy`);
    }
    return {
      id,
      label: label as string,
      data: e.data as string,
      sha256: e.sha256 as string,
      version: 1,
      updated: e.updated as string,
      editable: e.editable as boolean,
      privacy: e.privacy as Privacy,
    };
  });
  if (typeof d.default !== "string" || !seen.has(d.default)) {
    fail("the tree list's default is not one of its trees");
  }
  return { default: d.default as string, generated: d.generated as string, trees };
}

export interface Choice {
  readonly tree: TreeEntry;
  readonly notice: string | null;
  readonly replace: boolean;
}

export function choose(index: TreeIndex, asked: string | null): Choice {
  const byId = (id: string) => index.trees.find((t) => t.id === id)!;
  if (asked == null || asked === "") {
    return { tree: byId(index.default), notice: null, replace: false };
  }
  const found = index.trees.find((t) => t.id === asked);
  if (found) return { tree: found, notice: null, replace: false };
  const notice = "That tree was not found, so the default tree is shown.";
  return { tree: byId(index.default), notice, replace: true };
}

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function sha256(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) fail("this browser cannot check the tree's hash");
  return hex(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
}

export async function readTree(bytes: Uint8Array, tree: TreeEntry): Promise<unknown> {
  if (bytes.byteLength > LIMITS.data) {
    fail(`${tree.label} is larger than ${LIMITS.data / 1024 / 1024} MiB`);
  }
  if ((await sha256(bytes)) !== tree.sha256) fail(`${tree.label} did not match its hash`);
  let doc: unknown;
  let text = "";
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    doc = JSON.parse(text);
  } catch {
    fail(`${tree.label} is not valid JSON`);
  }
  const twice = repeatedKey(text);
  if (twice != null) fail(`${tree.label} names a field twice in one object: ${named(twice)}`);
  checkFamily(doc, tree.label);
  return doc;
}

export function repeatedKey(json: string): string | null {
  const stack: (Set<string> | null)[] = [];
  let expectKey = false;
  for (let i = 0; i < json.length; i++) {
    const c = json[i];
    if (c === "{") {
      stack.push(new Set());
      expectKey = true;
    } else if (c === "[") {
      stack.push(null);
      expectKey = false;
    } else if (c === "}" || c === "]") {
      stack.pop();
      expectKey = false;
    } else if (c === ",") {
      expectKey = stack.at(-1) != null;
    } else if (c === '"') {
      let j = i + 1;
      while (json[j] !== '"') j += json[j] === "\\" ? 2 : 1;
      const keys = stack.at(-1);
      if (expectKey && keys) {
        const key = JSON.parse(json.slice(i, j + 1)) as string;
        if (keys.has(key)) return key;
        keys.add(key);
      }
      expectKey = false;
      i = j;
    }
  }
  return null;
}

const BODY = {
  top: ["version", "people", "unions"],
  person: ["id", "name", "given", "born", "died", "aka"],
  aka: ["name", "source"],
  event: ["date", "place"],
  union: ["id", "partners", "children"],
} as const;


function only(
  v: unknown,
  keys: readonly string[],
  where: string,
  label: string,
): Record<string, unknown> {
  if (!isObject(v)) fail(`${label} is not a family tree: ${where} is not an object`);
  const o = v as Record<string, unknown>;
  const extra = Object.keys(o).find((k) => !keys.includes(k));
  if (extra != null) {
    fail(`${label} carries a field the tree list does not allow: ${where}.${named(extra)}`);
  }
  return o;
}

const text = (v: unknown) => v == null || typeof v === "string";

function checkAka(aka: unknown, label: string): void {
  if (!Array.isArray(aka) || aka.length > AKA.names) {
    fail(`${label} is not a family tree: other spellings are not a list of at most ${AKA.names}`);
  }
  for (const raw of aka as unknown[]) {
    const a = only(raw, BODY.aka, "a spelling", label);
    const fits = (v: unknown, most: number) =>
      typeof v === "string" && v.trim() !== "" && [...v].length <= most;
    if (!fits(a.name, AKA.name) || !fits(a.source, AKA.source)) {
      fail(`${label} is not a family tree: a spelling has no usable name or source`);
    }
  }
}

function checkFamily(doc: unknown, label: string): void {
  const d = only(doc, BODY.top, "the tree", label);
  if (d.version !== 1 || !Array.isArray(d.people) || !Array.isArray(d.unions)) {
    fail(`${label} is not a family tree`);
  }
  for (const raw of d.people as unknown[]) {
    const p = only(raw, BODY.person, "a person", label);
    if (typeof p.id !== "string" || !text(p.name) || !text(p.given)) {
      fail(`${label} is not a family tree: a person has no usable id or name`);
    }
    if (p.aka != null) checkAka(p.aka, label);
    for (const k of ["born", "died"] as const) {
      if (p[k] == null) continue;
      const e = only(p[k], BODY.event, `a person's ${k}`, label);
      if (!text(e.date) || !text(e.place)) {
        fail(`${label} is not a family tree: an event is not text`);
      }
    }
  }
  for (const raw of d.unions as unknown[]) {
    const u = only(raw, BODY.union, "a union", label);
    const ids = (v: unknown) =>
      v == null || (Array.isArray(v) && v.every((x) => typeof x === "string"));
    if (typeof u.id !== "string" || !ids(u.partners) || !ids(u.children)) {
      fail(`${label} is not a family tree: a union names no usable people`);
    }
  }
}

export async function readCapped(res: Response, limit: number, what: string): Promise<Uint8Array> {
  if (res.type === "opaqueredirect" || res.redirected) {
    throw new SignedOut(`${what} was redirected`);
  }
  if (!res.ok) fail(`${what} answered ${res.status}`);
  if (Number(res.headers.get("content-length") ?? "0") > limit) fail(`${what} is too large`);
  const parts: Uint8Array[] = [];
  let size = 0;
  if (res.body) {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        fail(`${what} is too large`);
      }
      parts.push(value);
    }
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return bytes;
}

const GET: RequestInit = { credentials: "same-origin", redirect: "manual" };

async function get(path: string, init: RequestInit, what: string): Promise<Response> {
  try {
    return await fetch(path, init);
  } catch {
    return fail(`${what} could not be fetched`);
  }
}

export const fetchSource: TreeSource = {
  index: async () => {
    const res = await get(INDEX_PATH, { ...GET, cache: "no-cache" }, "the tree list");
    return readCapped(res, LIMITS.index, "the tree list");
  },
  data: async (path) => readCapped(await get(path, GET, "the tree"), LIMITS.data, "the tree"),
};

export const privacyLine = (p: Privacy) =>
  p === "living-detail"
    ? "Living people: details shown."
    : "Living people: names and relations only.";
