import { describe, expect, it } from "vitest";
import { demoOn, demoPaused, issuesHash, parseIssuesRoute, rootsFormsOf } from "../src/order/issues-route";
import { parseOrderRoute } from "../src/order/queue";

describe("the issues address", () => {
  it("reads #/issues and #/issues/<form> and nothing else", () => {
    expect(parseIssuesRoute("#/issues")).toEqual({ node: undefined });
    expect(parseIssuesRoute("#/issues/")).toEqual({ node: undefined });
    expect(parseIssuesRoute("#/issues/%40praxis-demo-1")).toEqual({ node: "@praxis-demo-1" });
    expect(parseIssuesRoute("#/issues/pending:c0ffee112233")).toEqual({ node: "pending:c0ffee112233" });
    expect(parseIssuesRoute("")).toBeUndefined();
    expect(parseIssuesRoute("#/@c0de0061/node")).toBeUndefined();
    expect(parseIssuesRoute("#/issuesx")).toBeUndefined();
  });

  it("survives a malformed escape by naming no node", () => {
    expect(parseIssuesRoute("#/issues/%E0%A4%A")).toEqual({ node: undefined });
  });

  it("round-trips through issuesHash", () => {
    for (const node of [undefined, "@praxis-demo-1", "pending:feed", "a/b c"]) expect(parseIssuesRoute(issuesHash(node))).toEqual({ node });
  });

  it("is a different address from the graph's central command", () => {
    expect(parseOrderRoute(issuesHash("@x")).central).toBe("issues");
  });
});

describe("the page's switches", () => {
  it("takes roots forms from ?roots and drops what is not a form id", () => {
    expect(rootsFormsOf("?roots=@a-roots,%20@b-roots,junk")).toEqual(["@a-roots", "@b-roots"]);
    expect(rootsFormsOf("?roots=junk")).toEqual([]);
    expect(rootsFormsOf("")).toEqual([]);
  });

  it("turns demo on by the bare key", () => {
    expect(demoOn("?demo")).toBe(true);
    expect(demoOn("?demo=1&x=2")).toBe(true);
    expect(demoOn("?roots=@a")).toBe(false);
    expect(demoOn("")).toBe(false);
  });

  it("starts the demo paused on ?demo=paused only", () => {
    expect(demoPaused("?demo=paused")).toBe(true);
    expect(demoPaused("?demo")).toBe(false);
    expect(demoPaused("")).toBe(false);
  });
});
