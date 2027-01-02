import { describe, expect, it } from "vitest";
import { blamesOutfit, plainRefusal, refusalKind } from "zanni-react/jotai";

describe("what figaro 0.108 says when it refuses an outfit", () => {
  it.each([
    ['rou2 acts for gluck and may name declared outfits only: "sol9" is not one (angelus.outfits lists them)', "figaro has no outfit sol9.", "outfit.unknown"],
    ['outfit "sol9" not found: no such file', "figaro has no outfit sol9.", "outfit.unknown"],
    ['outfit "short" has no system.provider', "the outfit short names no model. It needs a second one that does.", "outfit.no_model"],
    ["outfit role-lead gives a new figaro system.fanout: only the owner names an outfit that carries it", "the outfit role-lead can not be worn by a chat made here.", "outfit.not_allowed"],
  ])("%s", (why, plain, kind) => {
    expect(refusalKind(why)).toBe(kind);
    expect(blamesOutfit(why)).toBe(true);
    expect(plainRefusal(why)).toBe(plain);
  });

  it("leaves other reasons as they are", () => {
    expect(refusalKind("mint: the disk is full")).toBe("other");
    expect(blamesOutfit("connection lost: 1006")).toBe(false);
    expect(plainRefusal("connection lost: 1006")).toBe("connection lost: 1006");
  });
});
