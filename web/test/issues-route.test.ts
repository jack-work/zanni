import { describe, expect, it } from "vitest";
import { issuesHash, parseIssuesRoute, rootsFormsOf } from "../src/order/issues-route";
import { parseOrderRoute } from "../src/order/queue";

describe("the issues address", () => {
  it("reads #/issues and #/issues/<form> and nothing else", () => {
    expect(parseIssuesRoute("#/issues")).toEqual({ node: undefined });
    expect(parseIssuesRoute("#/issues/")).toEqual({ node: undefined });
    expect(parseIssuesRoute("#/issues/%407e1a0001")).toEqual({ node: "@7e1a0001" });
    expect(parseIssuesRoute("#/issues/pending:c0ffee112233")).toEqual({ node: "pending:c0ffee112233" });
    expect(parseIssuesRoute("")).toBeUndefined();
    expect(parseIssuesRoute("#/@c0de0061/node")).toBeUndefined();
    expect(parseIssuesRoute("#/issuesx")).toBeUndefined();
  });

  it("survives a malformed escape by naming no node", () => {
    expect(parseIssuesRoute("#/issues/%E0%A4%A")).toEqual({ node: undefined });
  });

  it("round-trips through issuesHash", () => {
    for (const node of [undefined, "@7e1a0001", "pending:feed", "a/b c"]) expect(parseIssuesRoute(issuesHash(node))).toEqual({ node });
  });

  it("is a different address from the graph's central command", () => {
    expect(parseOrderRoute(issuesHash("@x")).central).toBe("issues");
  });
});

describe("the roots forms a link names", () => {
  it("takes roots forms from ?roots and drops what is not a form id", () => {
    const a = "@7e1a" + "0".repeat(27) + "a";
    const b = "@7e1a" + "0".repeat(27) + "b";
    expect(rootsFormsOf(`?roots=${a},%20${b},junk,@a-roots,@${"0".repeat(31)}`)).toEqual([a, b]);
    expect(rootsFormsOf("?roots=junk")).toEqual([]);
    expect(rootsFormsOf("")).toEqual([]);
  });
});
