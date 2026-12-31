import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseAsked, parsePlace } from "../src/comedia/route";
import { homes } from "../src/order/homes";
import { keepPlace } from "../../packages/react/src/jotai/lib/place";
import { endTap, fetchLeftTap, openHere, searchWithoutTap, takeTap, tapIn } from "../src/tap";

const A = "c0de000000a1";
const B = "c0de000000b2";
const WORD = "c0de000000c3";
const FORM = "0123456789abcdef".repeat(2);
const FIGARO = "f".repeat(32);

const at = (address: string) => history.replaceState(null, "", address);

describe("the address of a tap", () => {
  beforeEach(() => at("/chat/"));
  afterEach(() => at("/"));

  it.each([
    ["?tap=1&open=" + A, "#/order/local/all/" + A + "/focus/open"],
    ["?tap=1&open=" + A + "@" + FORM + "&word=" + WORD, "#/order/local/all/" + A + "/focus/open/" + WORD],
    ["?tap=1&open=" + A + "," + B, "#/order/asked/" + A + "," + B],
    ["?tap=1&open=" + A + "%2C" + B + "%40" + FORM, "#/order/asked/" + A + "," + B],
    ["?tap=1&open=" + A + "," + A, "#/order/local/all/" + A + "/focus/open"],
    ["?tap=1&aria=" + FIGARO, "#/mill/" + FIGARO],
    ["?tap=1&open=javascript:x&aria=%2F%2Fevil&word=x", ""],
    ["?tap=1", ""],
  ])("%s leads to %s when the # is lost at the sign-in", (search, hash) => {
    expect(tapIn(search, "mill")!.hash).toBe(hash);
    at("/chat/" + search);
    takeTap("mill");
    expect([location.search, location.hash]).toEqual([search, hash]);
  });

  it("is no tap without its word", () => {
    expect(tapIn("?open=" + A, "mill")).toBeUndefined();
  });

  it("leaves a # that is there alone, and remembers where the record lives", () => {
    at("/chat/?tap=1&open=" + A + "@" + FORM + "#/order/local/all");
    takeTap("mill");
    expect(location.hash).toBe("#/order/local/all");
    expect(homes().get(A)).toBe("@" + FORM);
    expect(sessionStorage.getItem("fw.homes")).toContain(FORM);
  });

  it("opens a figaro in the store of this host, whatever store the # names", () => {
    at("/chat/?tap=1&aria=" + FIGARO + "#/local/" + FIGARO);
    takeTap("mill");
    expect(location.hash).toBe("#/mill/" + FIGARO);
  });

  it("goes again and leaves the rest of the query as it was", () => {
    expect(searchWithoutTap("?rev=abc&tap=1&open=x&word=y&aria=z&formula-demo")).toBe("?rev=abc&formula-demo");
    expect(searchWithoutTap("?open=x")).toBe("?open=x");
    at("/chat/?rev=abc&tap=1&open=" + A + "#/order");
    endTap();
    expect(location.pathname + location.search + location.hash).toBe("/chat/?rev=abc#/order");
  });

  it("moves an open page without a load, on its own address only", () => {
    const here = (to: string) => openHere(new URL(to, location.href).href, "mill");
    expect(here("/chat/?tap=2&open=" + B + "#/order/local/all/" + B + "/focus/open")).toBe(true);
    expect([location.search, location.hash]).toEqual(["", "#/order/local/all/" + B + "/focus/open"]);
    expect(here("/chat/?tap=3&open=" + A)).toBe(true);
    expect(location.hash).toContain(A);
    expect(here("/chat/")).toBe(false);
    expect(here("/other/#/order")).toBe(false);
    expect(openHere("https://fig.example/chat/#/order", "mill")).toBe(false);
  });
});

describe("a tap the sign-in lost, left by the edge", () => {
  const leave = (search: string) => (document.cookie = "fig-tap=" + search + "; Path=/");
  beforeEach(() => {
    sessionStorage.clear();
    at("/?rev=abc#/mill/" + FIGARO);
  });
  afterEach(() => {
    document.cookie = "fig-tap=; Path=/; Max-Age=0";
    at("/");
  });

  it("is opened by the next start, once", () => {
    leave("tap=1&open=" + A);
    takeTap("mill");
    expect(location.search + location.hash).toBe("?rev=abc&tap=1&open=" + A + "#/order/local/all/" + A + "/focus/open");
    expect(document.cookie).toBe("");
  });

  it("does not stand against a newer address", () => {
    leave("tap=1&open=" + A);
    at("/?tap=2&open=" + B + "#/order/local/all/" + B + "/focus/open");
    takeTap("mill");
    expect([location.hash.includes(B), document.cookie]).toEqual([true, ""]);
  });

  it("is opened in the page that is signed in again", () => {
    leave("tap=1&open=" + A);
    const clear = vi.fn();
    fetchLeftTap("mill", true, clear);
    expect([location.search, location.hash.includes(A), document.cookie]).toEqual(["?rev=abc", true, ""]);
    expect(clear).toHaveBeenCalledOnce();
    fetchLeftTap("mill", true, clear);
    expect(clear).toHaveBeenCalledOnce();
  });

  it("is left to the page in sight", () => {
    leave("tap=1&open=" + A);
    const seen = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    fetchLeftTap("mill", true, () => {});
    expect([location.hash.includes(A), document.cookie !== ""]).toEqual([false, true]);
    seen.mockRestore();
    fetchLeftTap("mill", true, () => {});
    expect(location.hash).toContain(A);
  });

  it("is nothing when it is no tap", () => {
    leave("x");
    takeTap("mill");
    expect(location.search + location.hash).toBe("?rev=abc#/mill/" + FIGARO);
  });
});

describe("Reload in a page that is signed out", () => {
  afterEach(() => at("/"));

  it("leads back to the same place when the sign-in dropped the #, once", () => {
    at("/#/order/local/all/" + A);
    keepPlace();
    at("/");
    takeTap("mill");
    expect(location.hash).toBe("#/order/local/all/" + A);
    at("/");
    takeTap("mill");
    expect(location.hash).toBe("");
  });
});

describe("the list and the word in an address of Order", () => {
  it.each([
    ["#/asked/" + A + "," + B, [A, B]],
    ["#/asked/" + A + "%2C" + B + "," + A, [A, B]],
    ["#/asked/x,../" + A, []],
    ["#/asked", []],
    ["#/local/all", undefined],
  ])("%s", (hash, ids) => expect(parseAsked(hash)).toEqual(ids));

  it("a word stands behind the opened record", () => {
    expect(parsePlace("#/local/all/" + A + "/focus/open/" + WORD)).toEqual({ store: "local", root: "all", node: A, view: "focus", pane: true, word: WORD });
    expect(parsePlace("#/local/all/" + A + "/focus/open/x")).toEqual({ store: "local", root: "all", node: A, view: "focus", pane: true });
  });
});
