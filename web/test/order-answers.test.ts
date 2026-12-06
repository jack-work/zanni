import { describe, expect, it } from "vitest";
import type { EditResult, FormsClient, Json } from "figaro-forms";
import { ANSWERS_FORM, answerOf, answerPath, answerStateOf, answerValue, decodeSegment, encodeSegment, pathOfAsk, refusalText, sha256Hex, shownText, storedAnswer, writeAnswer, type Answer } from "../src/order/answers";

const FORM = "@c0de0001c0de0001c0de0001c0de0001";
const SHA = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

describe("answer paths", () => {
  it("keeps safe keys and escapes everything else, reversibly", () => {
    expect(encodeSegment("widget-keys_2")).toBe("widget-keys_2");
    expect(encodeSegment("a.b")).toBe("a~2Eb");
    expect(encodeSegment("~x")).toBe("~7Ex");
    expect(encodeSegment("ñ [*]#@")).toBe("~C3~B1~20~5B~2A~5D~23~40");
    for (const s of ["a.b.c", "~", "ñ [*]#@", "plain", "", "😀 x"]) expect(decodeSegment(encodeSegment(s))).toBe(s);
  });

  it("rejects what the encoder never makes", () => {
    expect(decodeSegment("a.b")).toBeUndefined();
    expect(decodeSegment("~2e")).toBeUndefined();
    expect(decodeSegment("~FF")).toBeUndefined();
  });

  it("is answers.<form>.<kind>.<key>, four segments with no dots in any", () => {
    expect(answerPath(FORM, "pending", "zanni.pick")).toEqual(["answers", "c0de0001c0de0001c0de0001c0de0001", "pending", "zanni~2Epick"]);
    expect(pathOfAsk({ form: "@c0de0101", kind: "queue", key: "c0de-seam" })).toEqual(["answers", "c0de0101", "queue", "c0de-seam"]);
    for (const seg of answerPath("@x.y", "pending", "a.b")) expect(seg).not.toContain(".");
  });
});

describe("the hash over the shown text", () => {
  it("is sha256 hex", async () => {
    expect(await sha256Hex("abc")).toBe(SHA);
  });

  it("covers the ask line and the context when they differ", () => {
    expect(shownText({ ask: "Go?", context: "Go?" })).toBe("Go?");
    expect(shownText({ ask: "Go?", context: "" })).toBe("Go?");
    expect(shownText({ ask: "Go on L1.", context: "Design closed." })).toBe("Go on L1.\n\nDesign closed.");
  });
});

const stored: Answer = { choice: "yes", note: "", at: "2026-11-25T20:30:00.000Z", ask_sha256: SHA, by: "boss" };

describe("stored answers", () => {
  it("reads the answer shape and nothing else", () => {
    expect(answerOf(stored as unknown as Json)).toEqual(stored);
    expect(answerOf({ choice: "maybe", at: "x", ask_sha256: "y" })).toBeUndefined();
    expect(answerOf("yes")).toBeUndefined();
    expect(answerOf({ choice: "no", at: "x" })).toBeUndefined();
  });

  it("finds the answer under its path", () => {
    const root = { answers: { c0de0101: { queue: { "c0de-seam": stored as unknown as Json } } } };
    expect(storedAnswer(root, ["answers", "c0de0101", "queue", "c0de-seam"])).toEqual(stored);
    expect(storedAnswer(root, ["answers", "c0de0101", "pending", "c0de-seam"])).toBeUndefined();
  });

  it("builds the value with a trimmed note, the time and the boss", () => {
    expect(answerValue("other", " later today ", SHA, new Date("2026-11-25T20:30:00Z"))).toEqual({ choice: "other", note: "later today", at: "2026-11-25T20:30:00.000Z", ask_sha256: SHA, by: "boss" });
  });
});

describe("answer states", () => {
  it("says what is true", () => {
    expect(answerStateOf(undefined, undefined, SHA)).toEqual({ kind: "none" });
    expect(answerStateOf(stored, { phase: "pending", at: stored.at }, SHA)).toEqual({ kind: "pending" });
    expect(answerStateOf(stored, { phase: "refused", reason: "no" }, SHA)).toEqual({ kind: "refused", reason: "no" });
    expect(answerStateOf(stored, { phase: "written", at: stored.at }, SHA)).toEqual({ kind: "written", answer: stored });
    expect(answerStateOf(stored, { phase: "written", at: "2026-11-25T20:00:00.000Z" }, SHA)).toEqual({ kind: "waiting", answer: stored });
    expect(answerStateOf(stored, undefined, SHA)).toEqual({ kind: "waiting", answer: stored });
    expect(answerStateOf(stored, undefined, "0".repeat(64))).toEqual({ kind: "stale", answer: stored });
    expect(answerStateOf(stored, undefined, undefined)).toEqual({ kind: "checking", answer: stored });
  });

  it("a written answer the form does not echo is not written", () => {
    expect(answerStateOf(undefined, { phase: "written", at: stored.at }, SHA)).toEqual({ kind: "none" });
  });
});

function fakeForms(o: { ready?: Promise<void>; result?: EditResult }) {
  const log: { op: string; form: string; path?: readonly string[]; value?: Json }[] = [];
  const replica = {
    ready: () => o.ready ?? Promise.resolve(),
    set: (path: readonly string[], value: Json) => {
      log.push({ op: "set", form: ANSWERS_FORM, path, value });
      return Promise.resolve(o.result ?? { ok: true, version: 2 });
    },
  };
  const forms = {
    retain: (id: string) => (log.push({ op: "retain", form: id }), replica),
    release: (id: string) => log.push({ op: "release", form: id }),
  } as unknown as FormsClient;
  return { forms, log };
}

describe("writing an answer", () => {
  const path = answerPath(FORM, "pending", "widget-keys");
  const value = answerValue("yes", "", SHA, new Date("2026-11-25T20:30:00Z"));

  it("retains the answers form, sets the one path and releases it", async () => {
    const { forms, log } = fakeForms({});
    expect(await writeAnswer(forms, path, value)).toEqual({ ok: true, version: 2 });
    expect(log).toEqual([
      { op: "retain", form: ANSWERS_FORM },
      { op: "set", form: ANSWERS_FORM, path, value },
      { op: "release", form: ANSWERS_FORM },
    ]);
  });

  it("hands back the daemon's refusal and sets once", async () => {
    const { forms, log } = fakeForms({ result: { ok: false, refusal: { key: "answers", kind: "denied", reason: "set denied" } } });
    const r = await writeAnswer(forms, path, value);
    expect(refusalText(r)).toBe("set denied (denied)");
    expect(log.filter((l) => l.op === "set")).toHaveLength(1);
  });

  it("refuses when the form does not load, without setting", async () => {
    const { forms, log } = fakeForms({ ready: Promise.reject(new Error("figaro: denied")) });
    expect(refusalText(await writeAnswer(forms, path, value))).toBe("figaro: denied (unavailable)");
    const slow = fakeForms({ ready: new Promise(() => {}) });
    expect(refusalText(await writeAnswer(slow.forms, path, value, 5))).toContain("did not load");
    expect([...log, ...slow.log].filter((l) => l.op === "set")).toEqual([]);
    expect(slow.log.at(-1)).toEqual({ op: "release", form: ANSWERS_FORM });
  });

  it("never writes outside answers", async () => {
    const { forms, log } = fakeForms({});
    const r = await writeAnswer(forms, ["comms", "pending", "x", "y"], value);
    expect(r.ok).toBe(false);
    expect(log).toEqual([]);
  });
});
