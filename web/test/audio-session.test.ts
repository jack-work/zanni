import { spy, audios } from "./support/audio-spy";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { AudioSession, bootAtom } from "zanni-react/jotai";
import { VoiceHub } from "../../packages/react/src/jotai/lib/voice-hub";
import type { SpeechHandlers, SpeechTransport, VoceApi, VoceOptions, VocePlayer } from "../../packages/react/src/jotai/audio/types";
import { mockDoor } from "./mock";
import type { AriaClient } from "figaro-forms/aria";
import fixture from "./fixtures/audio-session-ownership.json";

const atImport = { writes: [...spy.writes], contexts: spy.contexts, elements: spy.elements, mics: spy.mics };

const MAIN = "c0ffee01".repeat(4);
const under = '.nodi-turn[data-turn="26"] ';

type Row = { name: string; mic?: "deny"; steps: string[]; writes: string[]; media?: Partial<Record<"contexts" | "elements" | "mics", number>> };

let client: AriaClient | undefined;
let visibility: DocumentVisibilityState = "visible";
let status = 206;

Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
Object.defineProperty(document, "hidden", { configurable: true, get: () => visibility === "hidden" });

beforeEach(() => {
  visibility = "visible";
  status = 206;
  vi.stubGlobal("fetch", async () => new Response("", { status }));
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("pause"));
  });
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});

afterEach(() => {
  client?.close();
  window.location.hash = "";
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function drive(row: Row) {
  spy.denyMic = row.mic === "deny";
  let core: ReturnType<typeof mockDoor>["core"];
  ({ core, client } = mockDoor(1));
  window.location.hash = "#/home/" + MAIN;
  const store = createStore();
  store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "" });
  spy.reset();
  const view = render(createElement(Provider, { store }, createElement(App)));
  const press = (el: Element | null) => act(() => (el as HTMLElement).click());
  const voice = async (on: boolean) => {
    if (!document.querySelector(".fw-voice")) {
      press(document.querySelector(".zr-pit-knob"));
      await waitFor(() => expect(document.querySelector(".fw-voice")).toBeTruthy());
    }
    if ((document.querySelector(".fw-voice")!.getAttribute("aria-pressed") === "true") !== on) press(document.querySelector(".fw-voice"));
    await waitFor(() => expect(document.querySelector(".fw-voice")!.getAttribute("aria-pressed")).toBe(String(on)));
  };
  const page = (type: string, target: EventTarget, hidden?: boolean) =>
    act(() => {
      if (hidden !== undefined) visibility = hidden ? "hidden" : "visible";
      target.dispatchEvent(new Event(type));
    });
  const media = (type: string) => act(() => audios.forEach((a) => a.dispatchEvent(new Event(type))));
  for (const step of row.steps) {
    switch (step) {
      case "open":
        await waitFor(() => expect(document.querySelector(".fw")!.getAttribute("data-link")).toBe("live"));
        await waitFor(() => expect(document.querySelector(under + ".nodi-prose[data-settled]")).toBeTruthy());
        break;
      case "type-send": {
        const sent = core.sent?.length ?? 0;
        const box = document.querySelector("textarea[aria-label='Message']") as HTMLTextAreaElement;
        fireEvent.change(box, { target: { value: "please run the tests" } });
        press(document.querySelector(".zr-send"));
        await waitFor(() => expect(core.sent?.length ?? 0).toBe(sent + 1));
        break;
      }
      case "hide":
        page("visibilitychange", document, true);
        break;
      case "show":
        page("visibilitychange", document, false);
        break;
      case "pagehide":
        page("pagehide", window, true);
        break;
      case "pageshow":
        page("pageshow", window, false);
        break;
      case "tap-idle":
        act(() => {
          fireEvent.pointerDown(document.body, { isPrimary: true, button: 0 });
          fireEvent.pointerUp(document.body, { isPrimary: true, button: 0 });
          fireEvent.click(document.body, { button: 0, detail: 1 });
          fireEvent.touchEnd(document.body);
          fireEvent.keyDown(document.body, { key: "Shift" });
        });
        break;
      case "voice-on":
        await voice(true);
        break;
      case "voice-off":
        await voice(false);
        break;
      case "read": {
        const text = [...document.querySelectorAll<HTMLElement>(under + ".nodi-prose[data-settled] .nodi-text")].pop()!;
        act(() => {
          fireEvent.pointerDown(text, { isPrimary: true, button: 0 });
          fireEvent.click(text, { button: 0, detail: 1 });
        });
        await waitFor(() => expect(document.querySelector(".fw-msg-act[data-action='read']")).toBeTruthy());
        press(document.querySelector(".fw-msg-act[data-action='read']"));
        await waitFor(() => expect(audios.length).toBeGreaterThan(0));
        break;
      }
      case "playing":
        media("playing");
        break;
      case "ended":
        media("ended");
        break;
      case "stop":
        press(document.querySelector(under + ".voce .voce-play"));
        break;
      case "error":
        status = 500;
        media("error");
        await waitFor(() => expect(document.querySelector(under + ".voce")!.getAttribute("data-state")).toBe("error"));
        break;
      case "unmount":
        view.unmount();
        break;
      default:
        throw new Error("unknown step " + step);
    }
  }
  await act(() => new Promise((r) => setTimeout(r, 20)));
  return { writes: spy.writes, contexts: spy.contexts, elements: spy.elements, mics: spy.mics };
}

describe("audio session ownership (fixtures/audio-session-ownership.json)", () => {
  it("importing the app claims no session and makes no media", () => {
    expect(atImport).toEqual({ writes: [], contexts: 0, elements: 0, mics: 0 });
  });

  for (const row of fixture.rows as Row[]) {
    it(row.name, async () => {
      const got = await drive(row);
      expect(got.writes).toEqual(row.writes);
      for (const [k, n] of Object.entries(row.media ?? {})) expect({ [k]: got[k as keyof typeof got] }).toEqual({ [k]: n });
    });
  }
});

function rig() {
  const writes: string[] = [];
  const session = new AudioSession({ setType: (t) => writes.push(t) });
  return { session, writes };
}

describe("the audio session", () => {
  it("writes nothing until something plays", () => {
    const { session, writes } = rig();
    session.clip("a", false);
    session.release();
    expect(writes).toEqual([]);
  });

  it("claims playback when the first clip goes active and gives it back when the last ends", () => {
    const { session, writes } = rig();
    session.clip("a", true);
    session.clip("b", true);
    session.clip("a", false);
    expect(writes).toEqual(["playback"]);
    session.clip("b", false);
    expect(writes).toEqual(["playback", "auto"]);
  });

  it("gives playback back on release, once", () => {
    const { session, writes } = rig();
    session.clip("a", true);
    session.release();
    session.release();
    session.clip("a", false);
    expect(writes).toEqual(["playback", "auto"]);
  });

  it("holds play-and-record while hands-free records, even as read-aloud clips stop under it", () => {
    const { session, writes } = rig();
    session.clip("a", true);
    session.record(true);
    session.clip("a", false);
    session.release();
    expect(writes).toEqual(["playback", "play-and-record"]);
    session.record(false);
    expect(writes).toEqual(["playback", "play-and-record", "auto"]);
  });

  it("gives play-and-record back on every hands-free exit and claims nothing more", () => {
    const { session, writes } = rig();
    session.record(true);
    session.record(false);
    session.record(false);
    expect(writes).toEqual(["play-and-record", "auto"]);
  });

  it("reports playing while any clip is active", () => {
    const { session } = rig();
    expect(session.phase()).toBe("idle");
    session.clip("a", true);
    session.clip("b", true);
    expect(session.phase()).toBe("playing");
    session.clip("a", false);
    expect(session.phase()).toBe("playing");
    session.clip("b", false);
    expect(session.phase()).toBe("idle");
  });

  it("tells its listeners when a clip starts or stops, and not after they leave", () => {
    const { session } = rig();
    let n = 0;
    const off = session.subscribe(() => n++);
    session.clip("a", true);
    session.clip("a", true);
    off();
    session.clip("a", false);
    expect(n).toBe(1);
  });
});

describe("a reply spoken live with Voice on", () => {
  function hubRig() {
    const { session, writes } = rig();
    let handlers!: SpeechHandlers;
    const transport: SpeechTransport = { open: (_c, h) => ((handlers = h), { voice() {}, say() {}, cancel() {}, close() {} }) };
    const doc = document.implementation.createHTMLDocument("t");
    const slot = doc.createElement("div");
    const voce = {
      create(_d: Document, o: VoceOptions): VocePlayer {
        let state = "none";
        const set = (s: string) => ((state = s), o.change?.(s, "x"));
        return {
          el: doc.createElement("div"),
          start: () => (set("live"), true),
          push: () => true,
          end: () => set("draining"),
          fail: () => set("error"),
          stop: () => set("idle"),
          play: () => set("playing"),
          pause: () => set("paused"),
          destroy: () => {},
          speaking: () => state === "live",
          state: () => state,
          drained: () => set("idle"),
        } as unknown as VocePlayer;
      },
      unlock: () => null,
    } as unknown as VoceApi;
    const hub = new VoiceHub(
      { doc, voce, session, played: new Map(), audioSrc: (k) => k, audioStatus: async () => 200, speaking: () => {}, slot: () => slot, firstSlot: () => slot, wait: async () => {}, note: () => {} },
      MAIN,
      "home",
      transport,
    );
    hub.voice(true);
    const settle = () => new Promise((r) => setTimeout(r, 5));
    const speak = async () => {
      handlers.start!({ aria: MAIN, turn: 27, key: "home/" + MAIN + ":27/out", node: 1, cursor: "27.2", format: "pcm", rate: 24000, bits: 16, channels: 1 });
      handlers.chunk!({ aria: MAIN, turn: 27, node: 1, chars: 5, cursor: "x", offset: 0, bytes: 4, pcm: new ArrayBuffer(4) });
      await settle();
    };
    return { hub, writes, speak, settle, handlers: () => handlers };
  }

  it("claims playback when it starts and gives it back when Voice goes off", async () => {
    const r = hubRig();
    expect(r.writes).toEqual([]);
    await r.speak();
    expect(r.writes).toEqual(["playback"]);
    r.hub.voice(false);
    expect(r.writes).toEqual(["playback", "auto"]);
  });

  it("gives playback back when the speech fails", async () => {
    const r = hubRig();
    await r.speak();
    r.handlers().error!({ aria: MAIN, turn: 27, code: "speech" } as never);
    await r.settle();
    expect(r.writes).toEqual(["playback", "auto"]);
  });

  it("gives playback back when the hub closes with the page", async () => {
    const r = hubRig();
    await r.speak();
    r.hub.close();
    expect(r.writes).toEqual(["playback", "auto"]);
  });
});
