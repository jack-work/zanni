import { describe, expect, it } from "vitest";
import fixture from "./fixtures/handsfree-read.json";
import { HandsFree, STALL_MS, handsFreeSocketUrl, type Capture, type EndReason, type HandsFreeDeps, type HandsFreeSnapshot, type SocketLike } from "../../packages/react/src/jotai/lib/handsfree";

class FakeSocket implements SocketLike {
  binaryType = "blob";
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev?: { code?: number; reason?: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: (string | ArrayBuffer)[] = [];
  closed: number[] = [];
  send(data: string | ArrayBuffer) {
    this.sent.push(data);
  }
  close(code?: number) {
    this.readyState = 3;
    this.closed.push(code ?? 0);
  }
}

type Step = { do: string; n?: number; frame?: unknown; data?: string; code?: number; reason?: string; turn?: number; sock?: number; level?: number };
type Row = { name: string; media?: "denied" | "unsupported" | "first-denied"; capture?: "slow" | "fails" | "first-fails-late"; steps: Step[]; expect: Record<string, unknown> };

const flush = () => new Promise((r) => setTimeout(r, 0));

function rig(media: Row["media"], captureMode: Row["capture"]) {
  const recording: boolean[] = [];
  const live = [0, 1].map(() => {
    const on: Record<string, (() => void)[]> = {};
    const t = {
      readyState: "live",
      stop: () => (t.readyState = "ended"),
      addEventListener: (type: string, fn: () => void) => (on[type] ??= []).push(fn),
      fire: (type: string) => (on[type] ?? []).forEach((fn) => fn()),
    };
    return t;
  });
  let clock = 0;
  const order: string[] = [];
  let captureStops = 0;
  let captured: () => void = () => {};
  let failCapture: () => void = () => {};
  let captures = 0;
  let exit: (reason: EndReason) => void = () => {};
  let watching = 0;
  const audios: { state: string; closes: number; on: (() => void)[] }[] = [];
  const lastAudio = () => audios.at(-1) ?? { state: "none", closes: 0, on: [] };
  const sockets: FakeSocket[] = [];
  const timers: { fn: () => void; ms: number; due: number; gone: boolean }[] = [];
  const says: FakeSocket[] = [];
  const play = { ticks: [] as number[], scheduled: 0, stops: 0, closes: 0 };
  let tickCancels = 0;
  const sent: [number, string][] = [];
  const kept: string[] = [];
  let push: (pcm: ArrayBuffer, level: number) => void = () => {};
  let grant: () => void = () => {};
  const stream = { getTracks: () => live } as unknown as MediaStream;
  const live2 = [{ readyState: "live", stop() { this.readyState = "ended"; }, addEventListener() {} }];
  let asks = 0;
  const asked = new Promise<MediaStream>((resolve, reject) => {
    grant = () => (media === "denied" || media === "first-denied" ? reject(Object.assign(new Error("denied"), { name: "NotAllowedError" })) : resolve(stream));
  });
  asked.catch(() => {});
  const deps: HandsFreeDeps = {
    media: { devices: { getUserMedia: () => (asks++ === 0 ? asked : Promise.resolve({ getTracks: () => live2 } as unknown as MediaStream)) }, streaming: media !== "unsupported" },
    openAudio: () => {
      order.push("openAudio");
      const a = { state: "running", closes: 0, on: [] as (() => void)[] };
      audios.push(a);
      return {
        get state() {
          return a.state;
        },
        close: () => {
          a.closes++;
          a.state = "closed";
        },
        addEventListener: (_type: "statechange", fn: () => void) => a.on.push(fn),
      };
    },
    watch: (fn) => {
      exit = fn;
      watching++;
      return () => {
        watching--;
        exit = () => {};
      };
    },
    open: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    openPlayback: () => ({
      outputLatencyMs: 20,
      now: () => clock,
      schedule: (pcm, rate, at) => {
        play.scheduled++;
        return at + (pcm.byteLength / 2 / rate) * 1000;
      },
      tick: (at) => {
        play.ticks.push(Math.round(at));
        return () => tickCancels++;
      },
      stop: () => play.stops++,
      close: () => play.closes++,
    }),
    openSay: () => {
      const s = new FakeSocket();
      says.push(s);
      return s;
    },
    capture: (_s, onFrame) => {
      push = onFrame;
      const cap: Capture = { stop: () => captureStops++ };
      if (captureMode === "fails") return Promise.reject(Object.assign(new Error("worklet"), { name: "AbortError" }));
      if (captureMode === "slow") return new Promise<Capture>((resolve) => (captured = () => resolve(cap)));
      if (captureMode === "first-fails-late" && captures++ === 0) return new Promise<Capture>((_resolve, reject) => (failCapture = () => reject(Object.assign(new Error("worklet"), { name: "AbortError" }))));
      return Promise.resolve(cap);
    },
    recording: (on) => (order.push("recording " + on), recording.push(on)),
    now: () => clock,
    setTimeout: (fn, ms) => {
      timers.push({ fn, ms, due: clock + ms, gone: false });
      return timers.length;
    },
    clearTimeout: (id) => {
      const t = timers[(id as number) - 1];
      if (t) t.gone = true;
    },
  };
  const hf = new HandsFree(deps);
  const sock = () => sockets[0];
  const run = async (step: Step) => {
    switch (step.do) {
      case "on":
        hf.on("home/abc", { sent: (m, t) => sent.push([m, t]), keep: (t) => kept.push(t) }, step.turn ?? -1);
        return;
      case "grant":
        grant();
        await flush();
        await flush();
        return;
      case "open": {
        const s = sock()!;
        s.readyState = 1;
        s.onopen?.();
        return;
      }
      case "frames":
        for (let i = 0; i < (step.n ?? 1); i++) push(new Uint8Array(1280).fill(1).buffer, 0.5);
        return;
      case "say":
        sockets[step.sock ?? 0]?.onmessage?.({ data: JSON.stringify(step.frame) });
        return;
      case "raw":
        sock()?.onmessage?.({ data: step.data });
        return;
      case "off":
        hf.off();
        return;
      case "cancel":
        hf.cancel();
        return;
      case "exit":
        exit(step.reason as EndReason);
        return;
      case "again":
        hf.off();
        hf.dispose("unmount");
        return;
      case "capturefail":
        failCapture();
        await flush();
        await flush();
        return;
      case "captured":
        captured();
        await flush();
        return;
      case "clear":
        hf.clear();
        return;
      case "drop": {
        const s = sock()!;
        s.readyState = 3;
        s.onclose?.(step.code === undefined ? undefined : { code: step.code, reason: step.reason ?? "" });
        return;
      }
      case "timeout": {
        const t = timers.filter((x) => x.ms !== STALL_MS && !x.gone).at(-1);
        if (t) {
          t.gone = true;
          t.fn();
        }
        return;
      }
      case "advance": {
        const until = clock + (step.n ?? 0);
        for (;;) {
          const next = timers.filter((x) => !x.gone && x.ms !== STALL_MS && x.due <= until).sort((a, b) => a.due - b.due)[0];
          if (!next) break;
          clock = Math.max(clock, next.due);
          next.gone = true;
          next.fn();
        }
        clock = until;
        return;
      }
      case "level":
        for (let i = 0; i < (step.n ?? 1); i++) push(new Uint8Array(1280).fill(1).buffer, step.level ?? 0);
        return;
      case "speak":
        hf.speak(step.turn ?? 0);
        return;
      case "mute":
        hf.mute();
        await flush();
        return;
      case "unmute":
        hf.unmute();
        await flush();
        await flush();
        return;
      case "stopreading":
        hf.stopReading();
        return;
      case "sayopen": {
        const s = says[0]!;
        s.readyState = 1;
        s.onopen?.();
        return;
      }
      case "saytext":
        says[0]?.onmessage?.({ data: JSON.stringify(step.frame) });
        return;
      case "chunk":
        says[0]?.onmessage?.({ data: new ArrayBuffer(Math.round(((step.n ?? 1000) * 24000 * 2) / 1000)) });
        return;
        return;
      case "track":
        live[0]!.fire(step.reason ?? "mute");
        return;
      case "context": {
        const a = lastAudio();
        a.state = step.reason ?? "interrupted";
        a.on.forEach((fn) => fn());
        return;
      }
        return;
      case "stall":
        clock += step.n ?? 2000;
        timers.filter((t) => t.ms === STALL_MS && !t.gone).at(-1)?.fn();
        return;
      default:
        throw new Error("unknown step " + step.do);
    }
  };
  const seen = () => {
    const s = sock();
    const snap: HandsFreeSnapshot = hf.snapshot();
    return {
      state: snap.state,
      msg: snap.msg,
      preview: snap.preview,
      note: snap.note,
      stop: snap.stop,
      sent,
      kept,
      client: (s?.sent ?? []).filter((x): x is string => typeof x === "string").map((x) => (JSON.parse(x) as { type: string }).type),
      frames: (s?.sent ?? []).filter((x) => typeof x !== "string").length,
      closed: s?.closed ?? [],
      recording,
      tracks: live.map((t) => t.readyState),
      captureStops,
      says: says.length,
      sayClient: (says[0]?.sent ?? []).filter((x): x is string => typeof x === "string").map((x) => JSON.parse(x) as Record<string, unknown>),
      sayClosed: says[0]?.closed ?? [],
      play,
      clientFrames: (s?.sent ?? []).filter((x): x is string => typeof x === "string").map((x) => JSON.parse(x) as Record<string, unknown>),
      zeroFrames: (s?.sent ?? []).filter((x): x is ArrayBuffer => typeof x !== "string").filter((b) => new Uint8Array(b).every((v) => v === 0)).length,
      sending: snap.sending,
      awaiting: snap.awaiting,
      replyAfter: snap.replyAfter,
      tickCancels,
      tailMs: snap.tailMs,
      order,
      audio: lastAudio().state,
      audioCloses: audios.reduce((n, a) => n + a.closes, 0),
      audios: audios.length,
      tracks2: live2.map((t) => t.readyState),
      watchdogs: timers.filter((t) => t.ms === STALL_MS && !t.gone).length,
      watching,
      end: snap.end,
      ends: snap.ends,
      sockets: sockets.length,
    };
  };
  return { run, seen };
}

describe("hands-free reading, Mute and the drain (fixtures/handsfree-read.json)", () => {
  for (const row of fixture.rows as Row[]) {
    it(row.name, async () => {
      const r = rig(row.media, row.capture);
      for (const step of row.steps) await r.run(step);
      const got = r.seen() as Record<string, unknown>;
      const picked = Object.fromEntries(Object.keys(row.expect).map((k) => [k, got[k]]));
      expect(picked).toEqual(row.expect);
    });
  }
});
