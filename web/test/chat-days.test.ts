import { describe, expect, it } from "vitest";
import { byDay, holdDays, whenOf, type Dated } from "../../packages/react/src/jotai/lib/chat-days";

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
const NOW = at(30, 9);
const row = (id: string, activeAt?: number, state = "idle"): Dated => ({ id, state, activeAt });
const ids = (groups: ReturnType<typeof byDay>) => groups.map((g) => [g.day, g.rows.map((r) => r.id)]);

describe("the chats by day", () => {
  it("splits at midnight, not by 24 hours, and drops an empty day", () => {
    const rows = [row("a", at(30, 0)), row("b", at(29, 23, 59)), row("c", at(29, 0)), row("d", at(28, 23, 59)), row("e")];
    expect(ids(byDay(rows, NOW))).toEqual([["Today", ["a"]], ["Yesterday", ["b", "c"]], ["Earlier", ["d", "e"]]]);
    expect(ids(byDay([row("d", at(20, 9))], NOW))).toEqual([["Earlier", ["d"]]]);
  });

  it("counts who works now as today, whenever it was last heard", () => {
    expect(ids(byDay([row("a", at(2, 9), "active")], NOW))).toEqual([["Today", ["a"]]]);
    expect(whenOf(row("a", at(2, 9), "active"), NOW)).toBe("now");
  });

  it("says a time, a weekday, a date, or nothing", () => {
    expect(whenOf(row("a", at(30, 8, 5)), NOW)).toMatch(/^0?8:05/);
    expect(whenOf(row("a", at(26, 8)), NOW)).toBe("Sat");
    expect(whenOf(row("a", at(2, 8)), NOW)).toBe("Dec 2");
    expect(whenOf(row("a"), NOW)).toBe("");
  });

  it("moves no row under a finger: places stay, words are fresh, a new chat waits, one that left the feed stays", () => {
    const before = byDay([row("a", at(30, 8)), row("b", at(30, 7)), row("c", at(29, 7)), row("d", at(29, 6))], NOW);
    const after = holdDays(before, [row("new", at(30, 9)), row("c", at(30, 9), "active"), row("b", at(30, 9)), row("a", at(30, 8))], NOW);
    expect(ids(after)).toEqual([["Today", ["a", "b"]], ["Yesterday", ["c", "d"]]]);
    expect(after[1]!.rows[0]!.state).toBe("active");
  });

  it("takes his own new chat in on top of today, once, and moves nothing else", () => {
    const own = [row("mine", at(30, 9))];
    const before = byDay([row("c", at(29, 7)), row("d", at(29, 6))], NOW);
    const after = holdDays(before, [...own, row("other", at(30, 9)), row("d", at(30, 9))], NOW, own);
    expect(ids(after)).toEqual([["Today", ["mine"]], ["Yesterday", ["c", "d"]]]);
    expect(ids(holdDays(after, [row("mine", at(30, 9), "active")], NOW, own))).toEqual(ids(after));
  });
});
