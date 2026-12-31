import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { askHandsFreeOfferAtom, bootAtom } from "zanni-react/jotai";
import { environmentOf } from "../../packages/react/src/jotai/telemetry/trace";
import { App } from "../src/app";
import { wordsOf } from "../src/host";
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
    expect(wordsOf(hostOf({}))).toEqual({ store: "local", endpoint: "rpc", order: true, environment: null, notify: null, signOut: null, questions: null, ...WAYS });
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
  it.each(["index.html", "order/index.html"])("%s names no store, no person and no address of another site", (page) => {
    expect(readFileSync(page, "utf8")).not.toMatch(/data-(store|person)=/);
    expect(/<div id="app"[^>]*>/.exec(readFileSync(page, "utf8"))![0]).not.toContain("://");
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
