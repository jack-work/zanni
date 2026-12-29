import type { BoundFormState } from "figaro-forms/aria";
import type { JsonObject } from "figaro-forms";

export const READ_WORD = {
  refused: "closed to you",
  gone: "gone",
  failed: "could not be read",
  incompatible: "cannot be read by this page",
} as const;

const NOT_FOUND = /\b(form|aria) \S+ not found/;
const REFUSED = /\b(grant|role|denied|refus|door|policy|not allowed)/i;

export type ReadFailure = "refused" | "gone" | "failed";

export const failureOf = (error: string): ReadFailure =>
  NOT_FOUND.test(error) ? "gone" : REFUSED.test(error) ? "refused" : "failed";

export type FormLook =
  | { readonly look: "ready"; readonly root: JsonObject }
  | { readonly look: "loading" | "refused" | "gone" | "unreadable" | "failed" };

export function lookOf(
  form: Pick<BoundFormState, "ready" | "phase" | "root" | "error">,
): FormLook {
  if (form.phase === "gone") return { look: "gone" };
  if (form.phase === "failed") return { look: failureOf(form.error ?? "") };
  if (form.phase === "incompatible") return { look: "unreadable" };
  return form.ready ? { look: "ready", root: form.root } : { look: "loading" };
}
