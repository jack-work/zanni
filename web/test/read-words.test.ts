import { describe, expect, it } from "vitest";
import { unreadWhy } from "../src/order/board";
import { READ_WORD, lookOf } from "../src/order/read-words";
import type { FormRead } from "../src/order/derive";

const read = (over: Partial<FormRead>): FormRead => ({ root: undefined, ready: false, refusal: undefined, phase: "ready", freshness: undefined, ...over }) as FormRead;

describe("the words for a form that cannot be read", () => {
  it("are the same on the asks board", () => {
    expect(unreadWhy(read({ refusal: { kind: "", reason: "" } as never }))).toBe(READ_WORD.refused);
    expect(unreadWhy(read({ phase: "gone" }))).toBe(READ_WORD.gone);
    expect(unreadWhy(read({ phase: "failed" }))).toBe(READ_WORD.failed);
    expect(unreadWhy(read({ phase: "incompatible" }))).toBe(READ_WORD.incompatible);
  });

  it("name a read the endpoint refused as closed, with the endpoint's words", () => {
    const denied = "figaro: form @c0de0101 denied to this principal";
    expect(unreadWhy(read({ phase: "failed", error: denied }))).toBe(READ_WORD.refused + ": " + denied);
    expect(lookOf({ ready: false, phase: "failed", error: denied, root: {} }).look).toBe("refused");
    expect(unreadWhy(read({ phase: "failed", error: "figaro: form @c0de0101 not found" }))).toBe(READ_WORD.gone);
    expect(unreadWhy(read({ phase: "failed", error: "socket closed" }))).toBe(READ_WORD.failed);
  });

  it("stays readable after an edit on it was refused", () => {
    const form = { ...read({ refusal: { key: "title", kind: "denied", reason: "set denied" } as never }), ready: true, phase: "ready" as const, error: undefined };
    expect(lookOf(form).look).toBe("ready");
  });
});
