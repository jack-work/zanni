import {
  isObject,
  type EditResult,
  type FormsClient,
  type Json,
  type JsonObject,
} from "figaro-forms";
import type { BoundFormState } from "figaro-forms/aria";
import { bare } from "./charter";
import type { AskKind, BoardAsk } from "./board";

export const ANSWERS_FORM = "@asks-answers";
const ANSWERS_KEY = "answers";
const BY = "boss";
const READY_MS = 15_000;
const SET_MS = 15_000;
export const UNKNOWN = "unknown";

const CHOICES = ["yes", "no", "later", "other"] as const;
export type Choice = (typeof CHOICES)[number];

export interface Answer {
  readonly choice: Choice;
  readonly note: string;
  readonly at: string;
  readonly ask_sha256: string;
  readonly by: string;
}

const SAFE = /[A-Za-z0-9_-]/;
const UTF8 = new TextEncoder();
const FROM_UTF8 = new TextDecoder("utf-8", { fatal: true });

export function encodeSegment(s: string): string {
  let out = "";
  for (const ch of s) {
    if (SAFE.test(ch)) out += ch;
    else {
      for (const b of UTF8.encode(ch)) out += "~" + b.toString(16).toUpperCase().padStart(2, "0");
    }
  }
  return out;
}

export function decodeSegment(s: string): string | undefined {
  if (!/^(?:[A-Za-z0-9_-]|~[0-9A-F]{2})*$/.test(s)) return undefined;
  const bytes: number[] = [];
  for (let i = 0; i < s.length; ) {
    if (s[i] === "~") {
      bytes.push(parseInt(s.slice(i + 1, i + 3), 16));
      i += 3;
    } else bytes.push(s.charCodeAt(i++));
  }
  try {
    return FROM_UTF8.decode(new Uint8Array(bytes));
  } catch {
    return undefined;
  }
}

export const answerPath = (form: string, kind: AskKind, key: string): string[] => [
  ANSWERS_KEY,
  encodeSegment(bare(form)),
  kind,
  encodeSegment(key),
];

export const pathOfAsk = (ask: Pick<BoardAsk, "form" | "kind" | "key">): string[] =>
  answerPath(ask.form, ask.kind, ask.key);

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", UTF8.encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function answerOf(raw: Json | undefined): Answer | undefined {
  if (!isObject(raw)) return undefined;
  const { choice, note, at, ask_sha256, by } = raw;
  if (typeof choice !== "string" || !(CHOICES as readonly string[]).includes(choice)) {
    return undefined;
  }
  if (typeof at !== "string" || typeof ask_sha256 !== "string") return undefined;
  return {
    choice: choice as Choice,
    note: typeof note === "string" ? note : "",
    at,
    ask_sha256,
    by: typeof by === "string" ? by : "",
  };
}

export function storedAnswer(root: JsonObject, path: readonly string[]): Answer | undefined {
  let cur: Json | undefined = root;
  for (const seg of path) {
    if (!isObject(cur)) return undefined;
    cur = cur[seg];
  }
  return answerOf(cur);
}

export function answerValue(choice: Choice, note: string, sha: string, at: Date): Answer {
  return { choice, note: note.trim(), at: at.toISOString(), ask_sha256: sha, by: BY };
}

export type Local =
  | { readonly phase: "pending"; readonly at: string }
  | { readonly phase: "written"; readonly at: string }
  | { readonly phase: "refused"; readonly reason: string }
  | { readonly phase: "unknown"; readonly at: string; readonly unsent: boolean };

export type AnswerState =
  | { readonly kind: "none" }
  | { readonly kind: "pending" }
  | { readonly kind: "refused"; readonly reason: string }
  | { readonly kind: "unknown"; readonly unsent: boolean }
  | { readonly kind: "written"; readonly answer: Answer }
  | { readonly kind: "waiting"; readonly answer: Answer }
  | { readonly kind: "stale"; readonly answer: Answer }
  | { readonly kind: "checking"; readonly answer: Answer };

export function answerStateOf(
  stored: Answer | undefined,
  local: Local | undefined,
  sha: string | undefined,
): AnswerState {
  if (local?.phase === "pending") return { kind: "pending" };
  if (local?.phase === "refused") return { kind: "refused", reason: local.reason };
  if (local?.phase === "unknown") return { kind: "unknown", unsent: local.unsent };
  if (!stored) return { kind: "none" };
  if (sha === undefined) return { kind: "checking", answer: stored };
  if (stored.ask_sha256 !== sha) return { kind: "stale", answer: stored };
  if (local?.phase === "written" && local.at === stored.at) {
    return { kind: "written", answer: stored };
  }
  return { kind: "waiting", answer: stored };
}

export function answersUnread(
  form: Pick<BoundFormState, "phase" | "refusal" | "error"> | null | undefined,
): string | undefined {
  if (!form) return undefined;
  if (form.refusal) return form.refusal.reason || form.refusal.kind;
  if (form.phase === "gone") return "the answers form is gone";
  if (form.phase === "failed") return form.error || "the answers form could not be bound";
  return undefined;
}

export function answersLocked(form: Pick<BoundFormState, "phase"> | null | undefined): boolean {
  return form?.phase === "failed" || form?.phase === "gone";
}

export function refusalText(r: EditResult): string {
  if (r.ok) return "";
  const { kind, reason } = r.refusal;
  return reason ? reason + (kind ? " (" + kind + ")" : "") : kind || "refused";
}

class Late extends Error {}

function within<T>(p: Promise<T>, ms: number, why: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Late(why)), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

export async function writeAnswer(
  forms: FormsClient,
  path: readonly string[],
  value: Answer,
  readyMs = READY_MS,
  setMs = SET_MS,
): Promise<EditResult> {
  if (path[0] !== ANSWERS_KEY || path.length !== 4) {
    return {
      ok: false,
      refusal: { key: path.join("."), kind: "invalid", reason: "not an answer path" },
    };
  }
  const replica = forms.retain(ANSWERS_FORM);
  try {
    await within(
      replica.ready(),
      readyMs,
      "the answers form did not load in " + readyMs / 1000 + " s",
    );
  } catch (e) {
    forms.release(ANSWERS_FORM);
    return {
      ok: false,
      refusal: {
        key: path.join("."),
        kind: "unavailable",
        reason: e instanceof Error ? e.message : String(e),
      },
    };
  }
  try {
    return await within(
      replica.set(path, value as unknown as Json),
      setMs,
      "no reply in " + setMs / 1000 + " s",
    );
  } catch (e) {
    return {
      ok: false,
      refusal: {
        key: path.join("."),
        kind: e instanceof Late ? UNKNOWN : "unavailable",
        reason: e instanceof Error ? e.message : String(e),
      },
    };
  } finally {
    forms.release(ANSWERS_FORM);
  }
}

export type Check = "written" | "absent" | "unsent";

export async function checkAnswer(
  forms: FormsClient,
  path: readonly string[],
  at: string,
  readyMs = READY_MS,
): Promise<Check | EditResult> {
  const replica = forms.retain(ANSWERS_FORM);
  try {
    await within(
      replica.ready(),
      readyMs,
      "the answers form did not load in " + readyMs / 1000 + " s",
    );
    if (storedAnswer(replica.confirmed, path)?.at === at) return "written";
    return replica.status.pending > 0 ? "unsent" : "absent";
  } catch (e) {
    return {
      ok: false,
      refusal: {
        key: path.join("."),
        kind: "unavailable",
        reason: e instanceof Error ? e.message : String(e),
      },
    };
  } finally {
    forms.release(ANSWERS_FORM);
  }
}
