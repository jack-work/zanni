import { describe, expect, it } from "vitest";
import { unreadWhy } from "../src/order/board";
import { PROBLEM_WORD } from "../src/order/issue-words";
import { lookOf } from "../src/order/issue-tree";
import type { FormRead } from "../src/order/derive";

const read = (over: Partial<FormRead>): FormRead => ({ root: undefined, ready: false, refusal: undefined, phase: "ready", freshness: undefined, ...over }) as FormRead;

describe("the words for a form that cannot be read", () => {
  it("are the same on the graph, the asks board and the issue tree", () => {
    expect(unreadWhy(read({ refusal: { kind: "", reason: "" } as never }))).toBe(PROBLEM_WORD.refused);
    expect(unreadWhy(read({ phase: "gone" }))).toBe(PROBLEM_WORD.gone);
    expect(unreadWhy(read({ phase: "failed" }))).toBe(PROBLEM_WORD.failed);
    expect(unreadWhy(read({ phase: "incompatible" }))).toBe(PROBLEM_WORD.unreadable);
  });

  it("name a read the endpoint refused as closed, with the endpoint's words, as the issue tree does", () => {
    const denied = "figaro: form @c0de0101 denied to this principal";
    expect(unreadWhy(read({ phase: "failed", error: denied }))).toBe(PROBLEM_WORD.refused + ": " + denied);
    expect(lookOf({ ready: false, refusal: undefined, phase: "failed", error: denied, root: {} }).look).toBe("refused");
    expect(unreadWhy(read({ phase: "failed", error: "figaro: form @c0de0101 not found" }))).toBe(PROBLEM_WORD.gone);
    expect(unreadWhy(read({ phase: "failed", error: "socket closed" }))).toBe(PROBLEM_WORD.failed);
  });
});
