import { describe, expect, it } from "vitest";
import { unreadWhy } from "../src/order/board";
import { PROBLEM_WORD } from "../src/order/issue-words";
import type { FormRead } from "../src/order/derive";

const read = (over: Partial<FormRead>): FormRead => ({ root: undefined, ready: false, refusal: undefined, phase: "ready", freshness: undefined, ...over }) as FormRead;

describe("the words for a form that cannot be read", () => {
  it("are the same on the graph, the asks board and the issue tree", () => {
    expect(unreadWhy(read({ refusal: { kind: "", reason: "" } as never }))).toBe(PROBLEM_WORD.refused);
    expect(unreadWhy(read({ phase: "gone" }))).toBe(PROBLEM_WORD.gone);
    expect(unreadWhy(read({ phase: "failed" }))).toBe(PROBLEM_WORD.failed);
    expect(unreadWhy(read({ phase: "incompatible" }))).toBe(PROBLEM_WORD.unreadable);
  });
});
