import { describe, expect, it } from "vitest";
import { refusalLine } from "../../packages/react/src/jotai/lib/form-edit";

describe("a refused set says why in the words of its kind", () => {
  it("a key the caller may not write is read-only", () => {
    for (const kind of ["denied", "read-only", "system-managed", "owner-held", "box-held"]) expect(refusalLine("system.model", { kind, reason: "no" })).toBe("system.model is read-only here: no");
  });

  it("a dropped link, a closed form or a bad value is not called read-only", () => {
    for (const kind of ["unavailable", "closed", "invalid", "refused"]) expect(refusalLine("title", { kind, reason: "the form was closed before the edit settled" })).toBe("title was not set: the form was closed before the edit settled");
  });
});
