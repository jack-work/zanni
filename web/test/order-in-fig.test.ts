import { createStore } from "jotai";
import { describe, expect, it } from "vitest";
import { chatHashAtom } from "zanni-react/jotai";
import { inOrder, parseRoute } from "../../packages/react/src/jotai/lib/route";
import { inFrame, parsePlace, placeHash } from "../src/comedia/route";
import { waitingIn } from "../src/order/august";

describe("Order inside fig", () => {
  it.each([["#/order", true], ["#/order/local/all", true], ["#/order?x", true], ["#/orders/abc", false], ["#/gluck/order", false], ["", false]])("has an address of its own: %j %j", (hash, mine) => {
    expect(inOrder(hash)).toBe(mine);
    if (mine) expect(parseRoute(hash)).toBeNull();
  });

  it("speaks the addresses of the page of its own, behind its word", () => {
    const hash = placeHash("all", "@a", "focus", true, "#/order");
    expect(hash).toBe("#/order/local/all/%40a/focus/open");
    expect(parsePlace(inFrame(hash, "#/order"))).toEqual(parsePlace(placeHash("all", "@a", "focus", true)));
    expect(parsePlace(inFrame("#/order", "#/order"))).toEqual({ store: "local", root: "all", node: undefined });
    expect(parsePlace(inFrame("#/local/all"))!.root).toBe("all");
  });

  it("counts the questions that wait for an answer", () => {
    const issues = { a: { type: "QUESTION", state: "NEW" }, b: { type: "QUESTION", state: "CLOSED" }, c: { type: "WORK", state: "NEW" }, d: { type: "QUESTION", state: "CLAIMED" } };
    expect(waitingIn({ august_index: { issues } })).toBe(1);
    expect(waitingIn({})).toBe(0);
  });

  it("writes down the chat only while Order covers it, so a reload finds the way back", () => {
    const page = createStore();
    page.set(chatHashAtom, "#/gluck/c0de0001");
    expect(sessionStorage).toHaveLength(0);
    page.set(chatHashAtom);
    expect(createStore().get(chatHashAtom)).toBe("#/gluck/c0de0001");
    page.set(chatHashAtom, "#/gluck/c0de0002");
    expect(sessionStorage).toHaveLength(0);
    expect(page.get(chatHashAtom)).toBe("#/gluck/c0de0002");
  });
});
