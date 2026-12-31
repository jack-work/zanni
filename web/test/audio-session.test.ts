import { spy, audios, SpeechSocket } from "./support/audio-spy";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { bootAtom, handsFreeSessionOwner, speakingAtom } from "zanni-react/jotai";
import { AudioSession, type VoceApi, type VoceOptions, type VocePlayer } from "zanni-react/speech";
import { rig as handsFreeRig, type Row as HandsFreeRow } from "./support/handsfree-rig";
import { VoiceHub } from "../../packages/react/src/jotai/lib/voice-hub";
import type { SpeechHandlers, SpeechTransport } from "../../packages/react/src/jotai/audio/types";
import { mockEndpoint } from "./mock";
import type { AriaClient } from "figaro-forms/aria";
import fixture from "./fixtures/audio-session-ownership.json";

const atImport = { writes: [...spy.writes], contexts: spy.contexts, elements: spy.elements, mics: spy.mics };

const MAIN = "c0ffee01".repeat(4);
const under = '.nodi-turn[data-turn="26"] ';

type Row = { name: string; mic?: "deny" | "fails"; steps: string[]; writes: string[]; voce?: string; context?: string; sounding?: number; speaking?: null; live?: boolean; media?: Partial<Record<"contexts" | "elements" | "mics", number>> };
type Table = { rows: { name: string; steps: string[]; writes: string[]; state?: string }[] };

let client: AriaClient | undefined;
let visibility: DocumentVisibilityState = "visible";
let status = 206;
let mediaQuiet = false;

Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
Object.defineProperty(document, "hidden", { configurable: true, get: () => visibility === "hidden" });

beforeEach(() => {
  visibility = "visible";
  status = 206;
  mediaQuiet = false;
  vi.stubGlobal("fetch", async () => new Response("", { status }));
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    if (!mediaQuiet) setTimeout(() => this.dispatchEvent(new Event("pause")), 0);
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

class ProbeSocket {
  static made: ProbeSocket[] = [];
  readyState = 0;
  binaryType = "blob";
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    ProbeSocket.made.push(this);
  }
  send() {}
  close() {
    this.closed = true;
  }
}

async function drive(row: Row) {
  spy.denyMic = row.mic === "deny";
  spy.failCapture = row.mic === "fails";
  ProbeSocket.made = [];
  if (row.steps.includes("offer") || row.steps.includes("offer-miss")) vi.stubGlobal("WebSocket", ProbeSocket);
  let core: ReturnType<typeof mockEndpoint>["core"];
  ({ core, client } = mockEndpoint(1));
  window.location.hash = "#/home/" + MAIN;
  const store = createStore();
  store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "" });
  spy.reset();
  const view = render(createElement(Provider, { store }, createElement(App)));
  const press = (el: Element | null) => act(() => (el as HTMLElement).click());
  const voice = async (on: boolean) => {
    if (!document.querySelector(".fw-voice")) {
      press(document.querySelector(".fw-status-name"));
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
      case "pagehide-visible":
        page("pagehide", window);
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
      case "speak": {
        await waitFor(() => expect(SpeechSocket.open.some((x) => x.readyState === 1)).toBe(true));
        const sock = SpeechSocket.open.find((x) => x.readyState === 1)!;
        const [turn, node] = document.querySelector(under + "[data-voice-slot]")!.getAttribute("data-voice-slot")!.split(":").map(Number);
        await act(async () => {
          sock.text({ type: "audio.start", turn, key: "home/" + MAIN + ":" + turn + "/out", node, cursor: turn + ".2", format: "pcm", rate: 24000, bits: 16, channels: 1 });
          sock.text({ type: "audio.chunk", turn, node, chars: 5, cursor: "x", offset: 0, bytes: 48000 });
          sock.pcm(48000);
          await new Promise((r) => setTimeout(r, 30));
        });
        await waitFor(() => expect(document.querySelector(under + ".voce")?.getAttribute("data-state")).toBe("live"));
        break;
      }
      case "mute-events":
        mediaQuiet = true;
        break;
      case "unmount":
        view.unmount();
        break;
      case "offer-miss": {
        await waitFor(() => expect(ProbeSocket.made.some((w) => w.url.includes("follow=say") && !w.closed)).toBe(true));
        const say = ProbeSocket.made.find((w) => w.url.includes("follow=say") && !w.closed)!;
        act(() => say.onclose?.());
        await waitFor(() => expect(ProbeSocket.made.some((w) => w.url.includes("reply_stream=probe") && !w.closed)).toBe(true));
        const up = ProbeSocket.made.find((w) => w.url.includes("reply_stream=probe") && !w.closed)!;
        act(() => up.onclose?.());
        await act(() => new Promise((r) => setTimeout(r, 20)));
        break;
      }
      case "after-30s": {
        const now = performance.now();
        vi.spyOn(performance, "now").mockImplementation(() => now + 31000);
        break;
      }
      case "pit":
        press(document.querySelector(".fw-status-name"));
        await waitFor(() => expect(document.querySelector(".fw-voice")).toBeTruthy());
        expect(document.querySelector(".fw-hands")).toBeNull();
        break;
      case "offer": {
        await waitFor(() => expect(ProbeSocket.made.some((w) => w.url.includes("follow=say") && !w.closed)).toBe(true));
        const probe = ProbeSocket.made.find((w) => w.url.includes("follow=say") && !w.closed)!;
        act(() => probe.onmessage?.({ data: JSON.stringify({ type: "ready", aria: MAIN, store: "home", input: true }) }));
        await waitFor(() => expect(probe.closed).toBe(true));
        await waitFor(() => expect(ProbeSocket.made.some((w) => w.url.includes("reply_stream=probe") && !w.closed)).toBe(true));
        const upgrade = ProbeSocket.made.find((w) => w.url.includes("reply_stream=probe") && !w.closed)!;
        act(() => upgrade.onmessage?.({ data: JSON.stringify({ type: "error", code: "bad-request", text: "the reply_stream query field must be fill or retire, given once" }) }));
        await waitFor(() => expect(upgrade.closed).toBe(true));
        break;
      }
      case "hands-free-on": {
        const asked = spy.mics;
        await waitFor(() => expect(document.querySelector<HTMLElement>(".fw")!.dataset.handsUsable).toBe(""), { timeout: 3000 });
        if (document.querySelector(".fw-voice") && !document.querySelector(".fw-hands")) {
          act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }));
          await waitFor(() => expect(document.querySelector(".fw-voice")).toBeNull());
        }
        if (!document.querySelector(".fw-voice")) press(document.querySelector(".fw-status-name"));
        await waitFor(() => expect((document.querySelector(".fw-hands") as HTMLButtonElement | null)?.disabled).toBe(false), { timeout: 3000 });
        press(document.querySelector(".fw-hands"));
        await waitFor(() => expect(spy.mics).toBe(asked + 1));
        await act(() => new Promise((r) => setTimeout(r, 20)));
        break;
      }
      case "hands-free-off":
        press(document.querySelector('[aria-label="Stop hands-free"]'));
        await waitFor(() => expect(document.querySelector('[aria-label="Stop hands-free"]')).toBeNull());
        break;
      default:
        throw new Error("unknown step " + step);
    }
  }
  await act(() => new Promise((r) => setTimeout(r, 20)));
  const voce = document.querySelector(under + ".voce")?.getAttribute("data-state") ?? undefined;
  await act(() => new Promise((r) => setTimeout(r, 30)));
  const speaking = store.get(speakingAtom);
  const live = [...document.querySelectorAll(".voce")].some((v) => v.getAttribute("data-state") === "live");
  return { writes: spy.writes, contexts: spy.contexts, elements: spy.elements, mics: spy.mics, voce, context: spy.made.at(-1)?.state, sounding: spy.sounding, speaking, live };
}

describe("audio session ownership (fixtures/audio-session-ownership.json)", () => {
  it("importing the app claims no session and makes no media", () => {
    expect(atImport).toEqual({ writes: [], contexts: 0, elements: 0, mics: 0 });
  });

  for (const row of fixture.rows as Row[]) {
    it(row.name, async () => {
      const got = await drive(row);
      expect(got.writes).toEqual(row.writes);
      if (row.voce) expect(got.voce).toBe(row.voce);
      if (row.context) expect(got.context).toBe(row.context);
      if (row.sounding !== undefined) expect({ sounding: got.sounding }).toEqual({ sounding: row.sounding });
      if (row.speaking !== undefined) expect(got.speaking).toBe(row.speaking);
      if (row.live !== undefined) expect({ live: got.live }).toEqual({ live: row.live });
      for (const [k, n] of Object.entries(row.media ?? {})) expect({ [k]: got[k as keyof typeof got] }).toEqual({ [k]: n });
    });
  }
});

function sessionRig() {
  const writes: string[] = [];
  const session = new AudioSession({ setType: (t) => writes.push(t) });
  return { session, writes };
}

describe("the audio session (fixtures/audio-session-ownership.json session)", () => {
  for (const row of (fixture as unknown as { session: Table }).session.rows) {
    it(row.name, () => {
      const { session, writes } = sessionRig();
      for (const step of row.steps) {
        const [verb, a, b] = step.split(" ");
        if (verb === "clip") session.clip(a!, b === "on");
        else if (verb === "record") session.record(a === "on");
        else if (verb === "release") session.release();
        else throw new Error("unknown step " + step);
      }
      expect(writes).toEqual(row.writes);
    });
  }

  it("reports playing while any clip is active", () => {
    const { session } = sessionRig();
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
    const { session } = sessionRig();
    let n = 0;
    const off = session.subscribe(() => n++);
    session.clip("a", true);
    session.clip("a", true);
    off();
    session.clip("a", false);
    expect(n).toBe(1);
  });
});

function hubRig() {
  const { session, writes } = sessionRig();
  let handlers!: SpeechHandlers;
  let hidden = false;
  const transport: SpeechTransport = { open: (_c, h) => ((handlers = h), { voice() {}, say() {}, cancel() {}, close() {} }) };
  const doc = document.implementation.createHTMLDocument("t");
  const slot = doc.createElement("div");
  const players: { state(): string; drained(): void }[] = [];
  const voce = {
    create(_d: Document, o: VoceOptions): VocePlayer {
      let state = "none";
      const set = (s: string) => ((state = s), o.change?.(s, "x"));
      const go = (table: Record<string, string>) => () => table[state] && set(table[state]!);
      const player = {
        el: doc.createElement("div"),
        start: () => (set("live"), true),
        push: () => true,
        end: go({ live: "draining", none: "idle" }),
        fail: go({ live: "lost", muted: "lost" }),
        stop: go({ live: "muted", draining: "idle" }),
        play: () => set("playing"),
        pause: go({ playing: "paused", loading: "paused" }),
        destroy: () => {},
        speaking: () => state === "live" || state === "draining",
        state: () => state,
        drained: go({ draining: "idle" }),
      };
      players.push(player);
      return player as unknown as VocePlayer;
    },
    unlock: () => null,
  } as unknown as VoceApi;
  const hub = new VoiceHub(
    { doc, voce, session, played: new Map(), audioSrc: (k) => k, audioStatus: async () => 200, speaking: () => {}, slot: () => slot, firstSlot: () => slot, wait: async () => {}, note: () => {}, hidden: () => hidden },
    MAIN,
    "home",
    transport,
  );
  hub.voice(true);
  const key = "home/" + MAIN + ":27/out";
  const run = async (step: string) => {
    switch (step) {
      case "speak":
        handlers.start!({ aria: MAIN, turn: 27, key, node: 1, cursor: "27.2", format: "pcm", rate: 24000, bits: 16, channels: 1 });
        handlers.chunk!({ aria: MAIN, turn: 27, node: 1, chars: 5, cursor: "x", offset: 0, bytes: 4, pcm: new ArrayBuffer(4) });
        break;
      case "end":
        handlers.end!({ aria: MAIN, turn: 27, key });
        break;
      case "drained":
        players.forEach((p) => p.drained());
        break;
      case "voice-off":
        hub.voice(false);
        break;
      case "error":
        handlers.error!({ aria: MAIN, turn: 27, code: "speech" } as never);
        break;
      case "disconnected":
        handlers.disconnected!();
        break;
      case "close":
        hub.close();
        break;
      case "hide":
        hidden = true;
        break;
      case "show":
        hidden = false;
        break;
      default:
        throw new Error("unknown step " + step);
    }
    await new Promise((r) => setTimeout(r, 5));
  };
  return { writes, run, state: () => players.at(-1)?.state() };
}

describe("a reply spoken live with Voice on (fixtures/audio-session-ownership.json hub)", () => {
  for (const row of (fixture as unknown as { hub: Table }).hub.rows) {
    it(row.name, async () => {
      const r = hubRig();
      for (const step of row.steps) await r.run(step);
      expect(r.writes).toEqual(row.writes);
      if (row.state) expect(r.state()).toBe(row.state);
    });
  }
});

type OwnedRow = HandsFreeRow & { writes: string[]; tracks?: string[]; made?: number };

describe("hands-free ownership of the audio session (fixtures/audio-session-ownership.json handsfree)", () => {
  for (const row of (fixture as unknown as { handsfree: { rows: OwnedRow[] } }).handsfree.rows) {
    it(row.name, async () => {
      const writes: string[] = [];
      const session = new AudioSession({ setType: (t) => writes.push(t) });
      const r = handsFreeRig(row, handsFreeSessionOwner(session));
      for (const step of row.steps) await r.run(step);
      expect(writes).toEqual(row.writes);
      if (row.tracks) expect(r.seen().micTracks).toEqual(row.tracks);
      if (row.made !== undefined) expect({ made: r.seen().made }).toEqual({ made: row.made });
    });
  }
});
