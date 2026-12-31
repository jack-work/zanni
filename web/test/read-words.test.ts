import { describe, expect, it } from "vitest";
import { lookOf } from "../src/order/read-words";

const read = (over: object) => lookOf({ ready: false, phase: "ready", root: {}, error: undefined, ...over } as Parameters<typeof lookOf>[0]).look;

describe("how a form that cannot be read is told", () => {
  it.each([
    ["figaro: form @c0de0101 denied to this principal", "refused"],
    ["figaro: form @c0de0101 not found", "gone"],
    ["socket closed", "failed"],
  ])("%s: %s", (error, look) => {
    expect(read({ phase: "failed", error })).toBe(look);
  });

  it("is gone, unreadable, still loading or ready by its phase", () => {
    expect([read({ phase: "gone" }), read({ phase: "incompatible" }), read({}), read({ ready: true })]).toEqual(["gone", "unreadable", "loading", "ready"]);
  });

  it("stays readable after an edit on it was refused", () => {
    expect(read({ ready: true, refusal: { key: "title", kind: "denied", reason: "set denied" } })).toBe("ready");
  });
});
