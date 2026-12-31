import { writeFileSync } from "node:fs";
import { applyRoot, getAt, type JsonObject, type Path } from "figaro-forms";
import { describe, expect, it } from "vitest";
import { actsOn, hinders, kidsOf, writeAct, type ActName, standsBy, type Around, type Inputs } from "../src/comedia/august-acts";

const NOW = Date.parse("2026-01-05T12:00:00Z");
const F = "@7e1a0000000000000000000000000001";
const LEAD = { form: "@7e1a00000000000000000000000000ff", name: "Mill Lead" };
const ME = { person: "gluck" };
const GIVEN: Inputs = { text: "Because.", proof: "COMMIT", result: "WONT_DO", verdict: "PASS", by: "" };
const issue = (more: object = {}) => ({ spec: 1, id: "7e1a0000000a", type: "WORK", title: "Dig", text: "Dig it.", owner: LEAD, asked: { by: ME, at: "2026-01-04T12:00:00Z" }, priority: "NEXT", state: "NEW", ...more });
const root = (more: object = {}) => ({ name: "august Dig", august: issue(more) }) as unknown as JsonObject;
const steps: object[] = [];
let ids = 0;

function step(before: JsonObject, act: ActName, given: Partial<Inputs> = {}, at: Path = ["august"], later = 0): JsonObject {
  const now = NOW + later;
  expect(actsOn(getAt(before, at) as JsonObject, now).map((a) => a.name)).toContain(act);
  const { patch, tooLong } = writeAct(before, at, act, { ...GIVEN, ...given }, ME, now, "7e1a000001" + String(ids++ % 90 + 10));
  expect(tooLong).toBe("");
  const after = applyRoot(patch, before);
  steps.push({ name: act + " on " + String((getAt(before, at) as JsonObject).type), at: new Date(now).toISOString(), before: { [F]: before }, after: { [F]: after } });
  return after;
}
const own = (r: JsonObject, at: Path = ["august"]) => getAt(r, at) as Record<string, any>;

describe("an action of August, written straight to the form as one patch", () => {
  it("goes the whole way of a work, and takes away what no longer belongs", () => {
    const said = step(root(), "comment", { text: "Which field?" });
    expect(Object.values(own(said).comments)).toEqual([{ by: ME, at: "2026-01-05T12:00:00Z", text: "Which field?" }]);
    const twice = step(said, "comment");
    expect(Object.keys(own(twice).comments)).toHaveLength(2);
    const claimed = step(twice, "claim");
    expect(own(claimed)).toMatchObject({ state: "CLAIMED", claim: { by: ME, until: "2026-01-06T12:00:00Z" } });
    const read = step(claimed, "to be read", { text: "abc123" });
    expect(own(read)).toMatchObject({ state: "REVIEW", offered: { kind: "COMMIT", value: "abc123" }, claim: { by: ME } });
    const back = step(read, "send back", {}, ["august"], 3_600_000);
    expect(own(back)).toMatchObject({ state: "CLAIMED", claim: { by: ME, until: "2026-01-06T13:00:00Z" } });
    expect(own(back)).not.toHaveProperty("offered");
    const passed = step(step(back, "to be read", { proof: "PAGE", text: "page.md" }), "pass");
    expect(own(passed).close).toEqual({ by: ME, result: "DONE", proof: { kind: "PAGE", value: "page.md" }, work_by: ME });
    for (const gone of ["claim", "offered"]) expect(own(passed)).not.toHaveProperty(gone);
    const again = step(passed, "reopen");
    expect(own(again).state).toBe("NEW");
    expect(own(again)).not.toHaveProperty("close");
  });

  it("gives up, closes as done and ends undone", () => {
    const claimed = step(root(), "claim");
    expect(own(step(claimed, "give up"))).toEqual(own(root()));
    expect(own(step(claimed, "done", { text: "abc" })).close).toEqual({ by: ME, result: "DONE", proof: { kind: "COMMIT", value: "abc" } });
    for (const from of [root(), claimed, step(claimed, "to be read")]) {
      const ended = own(step(from, "end undone"));
      expect(ended.close).toEqual({ by: ME, result: "WONT_DO", proof: { kind: "REASON", value: "Because." } });
      expect(ended).not.toHaveProperty("claim");
    }
    expect(own(step(root({ type: "QUESTION", answerer: "gluck" }), "end undone")).state).toBe("CLOSED");
    const late = root({ state: "CLAIMED", claim: { by: ME, until: "2026-01-05T11:00:00Z" } });
    expect(own(step(late, "claim")).claim.until).toBe("2026-01-06T12:00:00Z");
    const seat = { figaro: "7e1a00000000000000000000000000aa", role: LEAD };
    const theirs = root({ state: "CLAIMED", claim: { by: seat, until: "2026-01-05T11:00:00Z" } });
    expect(own(step(theirs, "claim")).claim).toEqual({ by: ME, until: "2026-01-06T12:00:00Z" });
  });

  it("leaves nothing of what stood in a claim, an offer or a closing before", () => {
    const old = { by: { figaro: "7e1a00000000000000000000000000aa", role: LEAD }, until: "2026-01-05T11:00:00Z", left: "over" };
    const proof = { kind: "PAGE", value: "old.md", left: "over" };
    const stale = { claim: old, offered: proof, close: { by: old.by, result: "DONE", proof, work_by: LEAD, superseded_by: F, left: "over" } };
    const clean = { NEW: {}, CLAIMED: { claim: { by: ME, until: old.until } }, REVIEW: { claim: { by: ME, until: old.until }, offered: { kind: "PAGE", value: "page.md" } }, CLOSED: {} };
    const written: Record<string, string[]> = { claim: ["claim"], "to be read": ["offered"], done: ["close"], "end undone": ["close"] };
    let tried = 0;
    for (const [state, more] of Object.entries(clean)) {
      for (const { name } of actsOn(issue({ ...stale, state }), NOW)) {
        for (const result of ["WONT_DO", "SUPERSEDED"] as const) {
          const given = { ...GIVEN, result, by: F + "#7e1a0000000b" };
          const after = (r: JsonObject) => own(applyRoot(writeAct(r, ["august"], name, given, ME, NOW, "7e1a00000199").patch, r));
          const [dirty, fresh] = [after(root({ ...more, ...stale, state })), after(root({ ...more, state }))];
          for (const key of written[name] ?? []) expect([state, name, key, dirty[key]]).toEqual([state, name, key, fresh[key]]);
          tried += (written[name] ?? []).length;
        }
      }
    }
    expect(tried).toBeGreaterThan(12);
  });

  it("writes an item that lies inside its parent under its own path", () => {
    const item = issue({ id: "7e1a0000000b", type: "REVIEW", subject: "abc", blocks: true }) as Record<string, unknown>;
    delete item.spec;
    const at = ["august", "children", "7e1a0000000b", "item"];
    const claimed = step(root({ children: { "7e1a0000000b": { item } } }), "claim", {}, at);
    const read = step(claimed, "done", { verdict: "CHANGES" }, at);
    expect(own(read, at)).toMatchObject({ state: "CLOSED", verdict: "CHANGES" });
    expect(own(read).state).toBe("NEW");
  });

  it("offers only what the spec allows from here", () => {
    const names = (more: object) => actsOn(issue(more), NOW).map((a) => a.name);
    const claim = { by: ME, until: "2026-01-05T13:00:00Z" };
    expect(names({})).toEqual(["comment", "claim", "end undone"]);
    expect(names({ state: "CLAIMED", claim })).toEqual(["comment", "to be read", "done", "give up", "end undone"]);
    expect(names({ state: "CLAIMED", claim, type: "QUESTION" })).toEqual(["comment", "give up", "end undone"]);
    expect(names({ state: "CLOSED" })).toEqual(["comment", "reopen"]);
    expect(names({ state: "ODD" })).toEqual(["comment"]);
  });

  it("tells the one who was too late what stands there now", () => {
    const by = { role: LEAD };
    const told = [{ state: "CLOSED", close: { by } }, { state: "CLAIMED", claim: { by } }, { state: "REVIEW", claim: { by: ME } }, {}].map((m) => standsBy(issue(m)));
    expect(told).toEqual(["Closed by Mill Lead meanwhile", "Claimed by Mill Lead meanwhile", "Given to be read by Gluck meanwhile", "Made new again meanwhile"]);
  });

  it("is hindered by an open child, a review that asks for changes, a wait and a text that is too long", () => {
    const act = (name: ActName, more: object = { state: "CLAIMED" }) => actsOn(issue(more), NOW).find((a) => a.name === name)!;
    const around = (more: Partial<Around> = {}): Around => ({ now: NOW, kids: [], waitsFor: [], ...more });
    const kid = (more: object) => ({ type: "WORK", state: "CLOSED", verdict: "", asked: "1", ...more });
    const done = (kids: Around["kids"]) => hinders(issue(), act("done"), GIVEN, around({ kids }));
    expect(done([kid({ state: "NEW" })])).toContain("still open");
    expect(done([kid({ type: "REVIEW", verdict: "CHANGES", asked: "2" }), kid({ type: "REVIEW", verdict: "PASS" })])).toContain("asks for changes");
    expect(done([kid({ type: "REVIEW", verdict: "CHANGES" }), kid({ type: "REVIEW", verdict: "PASS", asked: "2" })])).toBe("");
    expect(hinders(issue(), act("claim", {}), GIVEN, around({ waitsFor: ["Sow"] }))).toContain("Sow");
    expect(hinders(issue({ not_before: "2026-01-06T00:00:00Z" }), act("claim", {}), GIVEN, around())).toContain("before its time");
    expect(hinders(issue(), act("comment"), { ...GIVEN, text: "é".repeat(600) }, around())).toContain("176 bytes too long");
    expect(hinders(issue(), act("end undone"), { ...GIVEN, result: "SUPERSEDED" }, around())).toContain("@form#id");
    expect(kidsOf(issue({ children: { a: { form: F }, b: { form: F, moved: true }, c: { item: issue() } } }))).toMatchObject({ forms: [F], inline: [{ state: "NEW" }] });
    if (process.env.STEPS) writeFileSync(process.env.STEPS, JSON.stringify(steps));
  });
});
