import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { askHandsFreeOfferAtom, bootAtom } from "zanni-react/jotai";
import { environmentOf } from "../../packages/react/src/jotai/telemetry/trace";
import { App } from "../src/app";
import { wordsOf } from "../src/host";
import { boardOf, commitHref, homeIn, linksIn, setHome } from "../src/order/board";
import { mockEndpoint } from "./mock";

const hostOf = (words: Record<string, string>): Element => {
  const el = document.createElement("div");
  for (const [name, said] of Object.entries(words)) el.setAttribute("data-" + name, said);
  return el;
};
const WAYS = { audioUrl: "audio", sttUrl: "stt", attachUrl: "attach", pictureUrl: "picture", otel: "otel" };
const NONE = { audio: "", stt: "", attach: "", picture: "", otel: "", notify: "" };

describe("what the host says", () => {
  it("nothing said is a home that has everything", () => {
    expect(wordsOf(hostOf({}))).toEqual({ store: "local", endpoint: "rpc", order: true, environment: null, notify: null, signOut: null, ...WAYS });
  });

  it("an empty word is a way the host does not have, and no default comes back", () => {
    expect(wordsOf(hostOf({ ...NONE, store: "mill", order: "off" }))).toMatchObject({ store: "mill", order: false, audioUrl: "", sttUrl: "", attachUrl: "", pictureUrl: "", otel: "", notify: "" });
  });

  it("the shipped page can be told otherwise, word by word", () => {
    const tag = /<div id="app"[^>]*>/.exec(readFileSync("index.html", "utf8"))![0];
    for (const name of Object.keys(NONE)) expect(tag).toContain(" data-" + name + '="');
  });

  it.each([["prod", "fig.example.dev", "prod"], ["dev", "mill.example", "dev"], [null, "mill.example", "prod"], ["", "localhost", "dev"], ["other", "localhost", "dev"]] as const)("environment %j on %s is %s", (said, host, is) => {
    expect(environmentOf(host, said)).toBe(is);
  });
});

describe("no home stands in the code", () => {
  it.each(["index.html", "order/index.html"])("%s names no store, no person, no keel and no address of another site", (page) => {
    expect(readFileSync(page, "utf8")).not.toMatch(/data-(store|person|keel)=/);
    expect(/<div id="app"[^>]*>/.exec(readFileSync(page, "utf8"))![0]).not.toContain("://");
  });

  it("links nowhere and asks nobody until a host has spoken", () => {
    expect(commitHref("zanni", "c0ffee2")).toBeUndefined();
  });
});

describe("the page of the orders on another home", () => {
  afterEach(() => setHome({ person: "", keel: "" }));

  it("links to the keel of the host, and without one keeps the words and links nowhere", () => {
    const text = "zanni c0ffee2 and 2026/01/05/a.md";
    homeIn(hostOf({ person: "miller", keel: "https://keel.mill.example" }));
    expect(commitHref("zanni", "c0ffee2")).toBe("https://keel.mill.example/jack-zanni/diff/c0ffee2");
    setHome({ keel: "" });
    expect(linksIn(text).map((l) => [l.label, l.href])).toEqual([["2026/01/05/a.md", undefined], ["c0ffee2", undefined]]);
  });

  it("asks the person the host names", () => {
    const root = { queue: { a: { title: "One", state: "open", attention: "miller" }, b: { title: "Two", state: "open", attention: "somebody" }, c: { title: "Three", state: "open" } } };
    const form = { root, ready: true, refusal: undefined, phase: "ready" as const, freshness: "current" as const };
    const read = { id: "@c0de0101", form, role: undefined, queue: { id: "@c0de0101", name: "Mill", root: "@c0de0001" }, listed: true };
    setHome({ person: "miller" });
    expect(boardOf([read], 0).asks.map((a) => a.title)).toEqual(["One"]);
    setHome({ person: "" });
    expect(boardOf([read], 0).asks).toEqual([]);
  });
});

describe("fig on a host without voice and without files", () => {
  afterEach(() => {
    cleanup();
    window.location.hash = "";
    vi.unstubAllGlobals();
  });

  async function chat(ways: Partial<typeof WAYS>) {
    const opened: string[] = [];
    vi.stubGlobal("WebSocket", class { constructor(url: string) { opened.push(url); } addEventListener() {} close() {} });
    const { core, client } = mockEndpoint();
    window.location.hash = "#/mill/" + core.ids.main;
    const store = createStore();
    store.set(bootAtom, { stores: { mill: client }, store: "mill", mark: "", ...WAYS, ...ways });
    render(<Provider store={store}><App /></Provider>);
    await waitFor(() => expect(document.querySelector(".nodi-turn")).toBeTruthy(), { timeout: 4000 });
    store.set(askHandsFreeOfferAtom, "mill/" + core.ids.main);
    fireEvent.click(screen.getByRole("button", { name: "Open controls" }));
    await waitFor(() => expect(document.querySelector("[data-action=tree]")).toBeTruthy());
    const has = (what: string) => document.querySelector(what) !== null;
    const order = has("[data-action=order]");
    fireEvent.click(document.querySelector(".fw-status-name")!);
    await waitFor(() => expect(document.querySelector(".fw-menu")).toBeTruthy());
    return { attach: has(".zr-attach"), voice: has(".fw-menu [data-action=voice]"), order: order || has("[data-action=place]"), speech: opened.length > 0 };
  }

  it("offers neither, and asks for no speech", async () => {
    expect(await chat({ audioUrl: "", sttUrl: "", attachUrl: "" })).toEqual({ attach: false, voice: false, order: false, speech: false });
  });

  it("leads from an address of Order back to the chat he is in", async () => {
    await chat({});
    const here = window.location.hash;
    window.location.hash = "#/order/local/all";
    await waitFor(() => expect(window.location.hash).toBe(here));
    expect(document.querySelector(".nodi-turn")).toBeTruthy();
  });

  it("offers both where they are", async () => {
    expect(await chat({})).toEqual({ attach: true, voice: true, order: false, speech: true });
  });
});
