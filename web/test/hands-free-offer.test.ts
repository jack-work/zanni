import { spy } from "./support/audio-spy";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { bootAtom, handsFreeAdvertisedAtom, toggleHandsFreeAtom } from "zanni-react/jotai";
import { mockEndpoint } from "./mock";
import type { AriaClient } from "figaro-forms/aria";
import fixture from "./fixtures/hands-free-offer.json";

type Frame = Record<string, unknown>;
type Answers = { say?: Frame; probe?: Frame | "404"; session?: Frame };
type Step = { do: "open" | "shut" | "tap" | "later" | "withdraw" | "start" } | { do: "drawer"; tile: "absent" | "off" | "on" | "greyed"; last?: boolean } | { do: "state"; is: string } | ({ do: "gateway" } & Answers);
type Row = { name: string; gateway: Answers; steps: Step[]; sessions: number; mics: number };

const MAIN = "c0ffee01".repeat(4);
let answers: Answers = {};
let asked: string[] = [];
let client: AriaClient | undefined;

class GatewaySocket {
  readyState = 0;
  binaryType = "blob";
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string; wasClean: boolean }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(url: string) {
    const kind = url.includes("follow=say") ? "say" : url.includes("reply_stream=probe") ? "probe" : "session";
    asked.push(kind);
    setTimeout(() => act(() => this.answer(answers[kind])), 0);
  }
  private answer(frame: Frame | "404" | undefined) {
    if (this.readyState === 3) return;
    if (!frame || frame === "404") {
      this.readyState = 3;
      this.onclose?.({ code: 1006, reason: "", wasClean: false });
      return;
    }
    this.readyState = 1;
    this.onopen?.();
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  send() {}
  close() {
    this.readyState = 3;
  }
}

afterEach(() => {
  client?.close();
  window.location.hash = "";
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 60)));
const press = (el: Element) => act(() => (el as HTMLElement).click());
const tiles = () => [...document.querySelectorAll<HTMLElement>(".fw-controls .zr-pit-row")].map((r) => r.dataset.action);

async function drive(row: Row) {
  answers = row.gateway;
  asked = [];
  spy.reset();
  spy.denyMic = false;
  spy.failCapture = false;
  vi.stubGlobal("fetch", async () => new Response("", { status: 206 }));
  vi.stubGlobal("WebSocket", GatewaySocket);
  ({ client } = mockEndpoint(1));
  window.location.hash = "#/home/" + MAIN;
  const store = createStore();
  store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "" });
  render(createElement(Provider, { store }, createElement(App)));
  const shell = () => document.querySelector<HTMLElement>(".fw")!;
  for (const step of row.steps) {
    switch (step.do) {
      case "open":
        await waitFor(() => expect(shell().dataset.link).toBe("live"));
        await settle();
        break;
      case "drawer": {
        if (!document.querySelector(".fw-voice")) press(document.querySelector(".zr-pit-knob")!);
        await waitFor(() => expect(document.querySelector(".fw-voice")).toBeTruthy());
        await settle();
        const tile = document.querySelector<HTMLButtonElement>(".fw-hands");
        expect({ tile: !tile ? "absent" : tile.disabled ? "greyed" : tile.getAttribute("aria-pressed") === "true" ? "on" : "off" }).toEqual({ tile: step.tile });
        expect(tiles().filter((t) => t !== "hands-free")).toEqual(fixture.others);
        if (step.last) expect(tiles().at(-1)).toBe("hands-free");
        break;
      }
      case "shut":
        act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }));
        await waitFor(() => expect(document.querySelector(".fw-voice")).toBeNull());
        break;
      case "tap": {
        const tile = document.querySelector(".fw-hands");
        if (tile) press(tile);
        await settle();
        break;
      }
      case "state":
        await waitFor(() => expect(shell().dataset.hands).toBe(step.is));
        break;
      case "gateway": {
        const { do: _, ...more } = step;
        answers = { ...answers, ...more };
        break;
      }
      case "later": {
        const now = performance.now();
        vi.spyOn(performance, "now").mockImplementation(() => now + 31000);
        break;
      }
      case "withdraw":
        act(() => store.set(handsFreeAdvertisedAtom, false));
        break;
      case "start":
        act(() => store.set(toggleHandsFreeAtom));
        break;
    }
  }
  expect({ sessions: asked.filter((k) => k === "session").length, mics: spy.mics }).toEqual({ sessions: row.sessions, mics: row.mics });
}

describe("the drawer's Hands-free tile (fixtures/hands-free-offer.json)", () => {
  for (const row of fixture.rows as unknown as Row[]) it(row.name, () => drive(row));
});
