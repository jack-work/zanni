import { expect, describe, it } from "vitest";
import { keepInput, keptInput } from "../../packages/react/src/tree-draft";
import { UnsavedEdits } from "../../packages/react/src/jotai/lib/unsaved";
import { deskOf, keepOverLoads, whileWriting } from "../src/comedia/kept-acts";

const A = "c0de000000a1";

describe("what is half written stands over a load", () => {
  it("an answer, by its question", () => {
    keepInput(A, { choice: "Yes", text: "but" });
    expect(keptInput(A)).toEqual({ choice: "Yes", text: "but" });
    keepInput(A, { text: "" });
    expect([keptInput(A), localStorage.length]).toEqual([{}, 0]);
  });

  it("a comment in the details, once, and not after it was sent", () => {
    const one = { form: deskOf("@f", A), path: ["comment"], origin: A, kind: "text" as const, draft: "{}", said: "", why: "" };
    const done = keepOverLoads(new UnsavedEdits());
    const stop = whileWriting(() => [one]);
    window.dispatchEvent(new Event("pagehide"));
    const next = new UnsavedEdits();
    stop();
    keepOverLoads(next);
    expect(next.all()).toEqual([one]);
    expect(sessionStorage.getItem("comedia.acts")).toBeNull();
    done();
  });
});
