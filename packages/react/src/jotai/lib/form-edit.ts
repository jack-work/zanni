export function rawAt(root: unknown, path: string): unknown {
  let cur: unknown = root;
  for (const seg of path.split(".")) {
    if (cur === null || typeof cur !== "object" || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

export function draftOf(v: unknown): string {
  return v === undefined ? "" : JSON.stringify(v);
}

export function parseDraft(draft: string): unknown {
  try {
    return JSON.parse(draft);
  } catch {
    return draft;
  }
}

export function pathProblem(path: string): string {
  if (!path.trim()) return "Name a key.";
  if (path.split(".").some((s) => s === "")) return "A key has no empty segments.";
  return "";
}

const UNSETTLED = new Set(["invalid", "unavailable", "closed", "refused", "conflict"]);

export function refusalLine(path: string, r: { kind: string; reason: string } | undefined): string {
  if (!r) return "";
  const why = r.reason || r.kind;
  return UNSETTLED.has(r.kind) ? path + " was not set: " + why : path + " is read-only here: " + why;
}

export type FieldKind = "text" | "number" | "switch" | "json" | "nothing";

export const FIELD_KINDS: Record<FieldKind, string> = {
  text: "text",
  number: "number",
  switch: "true or false",
  json: "list or object",
  nothing: "nothing",
};

export function kindOf(v: unknown): FieldKind {
  if (v === null || v === undefined) return "nothing";
  if (typeof v === "string") return "text";
  if (typeof v === "number") return "number";
  return typeof v === "boolean" ? "switch" : "json";
}

export function draftIn(v: unknown): string {
  if (typeof v === "string") return v;
  if (v === null || v === undefined) return "";
  return typeof v === "object" ? JSON.stringify(v, null, 2) : String(v);
}

export type ReadDraft = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly why: string };

const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/;

export function readDraft(kind: FieldKind, draft: string): ReadDraft {
  if (kind === "text") return { ok: true, value: draft };
  if (kind === "nothing") return { ok: true, value: null };
  const said = draft.trim();
  if (kind === "switch") return { ok: true, value: said === "true" };
  if (kind === "number") {
    const value = Number(said);
    if (!NUMBER.test(said) || !Number.isFinite(value)) return { ok: false, why: "This is not a number." };
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) return { ok: false, why: "This number is too long to be kept exactly." };
    return { ok: true, value };
  }
  try {
    const value: unknown = JSON.parse(said);
    if (typeof value === "object" && value !== null) return { ok: true, value };
    return { ok: false, why: "This is neither a list nor an object." };
  } catch (e) {
    return { ok: false, why: "This is not JSON: " + (e instanceof Error ? e.message : String(e)) };
  }
}

const SECRET = /(^|[^a-z])(tokens?|keys?|credentials?|passwords?|passwd|pwd|passphrases?|secrets?|authorization|bearer|cookies?)([^a-z]|$)/;

export const isSecretKey = (key: string): boolean => SECRET.test(key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase());

export function holdsSecret(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  return Object.entries(v).some(([k, x]) => (!Array.isArray(v) && isSecretKey(k)) || holdsSecret(x));
}

export function nameProblem(name: string, part: object): string {
  if (!name) return "Give it a name.";
  if (/[.[\]]/.test(name)) return "A name has no dot and no bracket. To put it inside another field, open that one and add it there.";
  if (/[\u0000-\u001f\u007f]/.test(name)) return "A name is one line.";
  return Object.hasOwn(part, name) ? "There is a field of this name already." : "";
}

export function withHeld(names: readonly string[], held: ReadonlySet<string>, before: readonly string[]): string[] {
  const all = [...names];
  for (const name of before) {
    if (!held.has(name) || all.includes(name)) continue;
    const above = before.slice(0, before.indexOf(name)).findLast((n) => all.includes(n));
    all.splice(above === undefined ? 0 : all.indexOf(above) + 1, 0, name);
  }
  return all;
}

export function tellRefusal(r: { readonly kind: string; readonly reason: string }, what = "field"): { readonly said: string; readonly why: string } {
  const said = r.kind === "conflict" ? "Somebody changed this meanwhile." : UNSETTLED.has(r.kind) ? "This was not saved." : "You may not change this " + what + ".";
  return { said, why: r.kind === "conflict" ? "" : r.reason || r.kind };
}
