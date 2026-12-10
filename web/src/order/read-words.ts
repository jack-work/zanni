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
