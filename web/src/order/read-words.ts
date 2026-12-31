import type { BoundFormState } from "figaro-forms/aria";
import type { JsonObject } from "figaro-forms";

const NOT_FOUND = /\b(form|aria) \S+ not found/;
const REFUSED = /\b(grant|role|denied|refus|door|policy|not allowed)/i;

type ReadFailure = "refused" | "gone" | "failed";

const failureOf = (error: string): ReadFailure =>
  NOT_FOUND.test(error) ? "gone" : REFUSED.test(error) ? "refused" : "failed";

type FormLook =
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
