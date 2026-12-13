import { afterEach, expect, it, vi } from "vitest";
import { VoiceHub } from "../../packages/react/src/jotai/lib/voice-hub";
import { AudioSession } from "../../packages/react/src/jotai/lib/audio-session";
import voce from "../../assets/voce/voce.js";
import type { SpeechHandlers, VoceApi, VocePlayer } from "../../packages/react/src/jotai/audio/types";
import fixture from "./fixtures/voice-input-lifecycle.json";

const ARIA = "c0ffee01".repeat(4);
const FMT = { format: "pcm", rate: 24000, bits: 16, channels: 1 };
const owned: VoiceHub[] = [];
const roots: HTMLElement[] = [];
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

afterEach(() => {
  owned.splice(0).forEach((h) => h.close());
  roots.splice(0).forEach((r) => r.remove());
  vi.restoreAllMocks();
});

function rig() {
  const root = document.createElement("div");
  document.body.append(root);
  roots.push(root);
  const slots = Object.fromEntries(["reply", "input0", "input1"].map((name) => {
    const slot = document.createElement("div");
    slot.dataset.slot = name;
    root.append(slot);
    return [name, slot];
  }));
  const players: (VocePlayer & { audioId(): string })[] = [];
  const asks: unknown[] = [];
  let h!: SpeechHandlers;
  const engine = {
    ctx: {
      currentTime: 0,
      createBuffer: (_c: number, n: number, rate: number) => ({ getChannelData: () => new Float32Array(n), duration: n / rate }),
      createBufferSource: () => ({ connect() {}, disconnect() {}, start() {}, stop() {}, addEventListener() {} }),
    },
    out: {}, lead: 0, unlock() {}, running: () => true, busy: () => false, wait() {}, claim() {}, release() {}, drop() {},
  };
  const session = new AudioSession({ setType() {} });
  const hub = new VoiceHub({
    doc: document,
    voce: { create: (doc, opts) => {
      const p = voce.create(doc, { ...opts, engine, prebuffer: 0 });
      players.push(p);
      return p;
    } } as VoceApi,
    session,
    played: new Map(),
    audioSrc: (k) => "https://fixture.invalid/" + k,
    audioStatus: async () => 404,
    speaking() {},
    slot: () => slots.reply!,
    firstSlot: () => slots.reply!,
    inputSlot: (_turn, part) => slots["input" + part] ?? null,
    wait: async () => {},
    note() {},
  }, ARIA, "fixture", {
    open: (_ctx, handlers) => {
      h = handlers;
      return { voice() {}, cancel() {}, close() {}, say: (turn, input) => asks.push({ turn, ...input }) };
    },
  });
  owned.push(hub);
  h.ready!({ aria: ARIA, store: "fixture", input: true });
  return { hub, h, players, slots, asks, session };
}

for (const row of fixture.rows) {
  it(row.name, async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    const r = rig();
    for (const step of row.steps) {
      const part = step.endsWith("1") ? 1 : 0;
      const target = { turn: 27, source: "input" as const, from: 0 as const, part };
      const key = "fixture/" + ARIA + ":27/input-0-" + part + "/out";
      if (step === "ready") r.h.ready!({ aria: ARIA, store: "fixture", input: true });
      if (step === "disconnect") r.h.disconnected!();
      if (step === "close") r.hub.close();
      if (step === "stopAll") r.hub.stopAll();
      if (step.startsWith("start")) {
        const identity = step === "startReply" ? { turn: 27 } : target;
        r.h.start!({ aria: ARIA, ...identity, key, node: 0, cursor: "27.0", say: true, ...FMT });
      }
      if (step.startsWith("replay")) r.hub.replay(27, target);
      if (step.startsWith("cancel")) r.h.cancel!({ aria: ARIA, ...target, key, why: "client" });
      if (step.startsWith("error")) r.h.error!({ aria: ARIA, ...target, code: "speech", text: "unavailable" });
      if (step.startsWith("partialEnd")) r.h.end!({ aria: ARIA, ...target, key, partial: true });
      if (step.startsWith("chunk")) r.h.chunk!({ aria: ARIA, ...target, node: 0, cursor: "27.0", offset: 0, bytes: 4, pcm: new ArrayBuffer(4) });
      await settle();
    }
    expect(r.players).toHaveLength(row.created);
    if (row.lastKey) expect(r.players.at(-1)!.audioId()).toBe(row.lastKey.replace("ARIA", ARIA));
    for (const index of row.removed ?? []) expect(r.players[index]!.el.isConnected).toBe(false);
    for (const m of row.mounts ?? []) {
      const el = r.players[m.player]!.el;
      expect(el.parentElement).toBe(r.slots[m.slot]);
      expect(el.dataset.inputPart ?? null).toBe(m.part);
    }
    if (row.pauseMin) expect(pause.mock.calls.length).toBeGreaterThanOrEqual(row.pauseMin);
    if (row.phase) expect(r.session.phase()).toBe(row.phase);
  });
}
