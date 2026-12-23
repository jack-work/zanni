import { HandsFree, STALL_MS, type Capture, type CapturePlan, type EndReason, type HandsFreeDeps, type HandsFreeSnapshot, type SocketLike } from "../../../packages/react/src/jotai/lib/handsfree";

class FakeSocket implements SocketLike {
  binaryType = "blob";
  readyState = 0;
  replyStream = "";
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

export type Step = { do: string; n?: number; frame?: unknown; data?: string; code?: number; reason?: string; turn?: number; sock?: number; level?: number; plan?: CapturePlan };
export type Row = { name: string; media?: "denied" | "dismissed" | "unsupported" | "first-denied"; again?: "denied" | "slow"; capture?: "slow" | "fails" | "first-fails-late"; contexts?: "suspended" | "stuck"; playClock?: "lags" | "frozen"; steps: Step[]; expect: Record<string, unknown> };

const flush = () => new Promise((r) => setTimeout(r, 0));

type FakeTrack = { readyState: string; stop(): void; addEventListener(type: string, fn: () => void): void; fire(type: string): void };

function fakeTrack(): FakeTrack {
  const on: Record<string, (() => void)[]> = {};
  const t: FakeTrack = {
    readyState: "live",
    stop: () => (t.readyState = "ended"),
    addEventListener: (type, fn) => (on[type] ??= []).push(fn),
    fire: (type) => (on[type] ?? []).forEach((fn) => fn()),
  };
  return t;
}

export function rig({ media, capture: captureMode, again, contexts, playClock }: Pick<Row, "media" | "capture" | "again" | "contexts" | "playClock">, own?: HandsFreeDeps["audioSession"]) {
  let frozenAt: number | undefined;
  const playNow = () => (playClock === "lags" ? clock * 0.95 : playClock === "frozen" ? (frozenAt ??= clock) : clock);
  let gesture = false;
  const startState = contexts ? "suspended" : "running";
  const resumable = (c: { state: string; on: (() => void)[] }) => () => {
    if (c.state !== "suspended" || (contexts === "stuck" && !gesture)) return Promise.resolve();
    c.state = "running";
    c.on.forEach((fn) => fn());
    return Promise.resolve();
  };
  const player = { state: startState, on: [] as (() => void)[] };
  let playbacks = 0;
  const recording: (boolean | string)[] = [];
  const live = [fakeTrack(), fakeTrack()];
  let clock = 0;
  const order: string[] = [];
  let captureStops = 0;
  let captured: () => void = () => {};
  let failCapture: () => void = () => {};
  let captures = 0;
  let exit: (reason: EndReason) => void = () => {};
  let watching = 0;
  const audios: { state: string; closes: number; on: (() => void)[]; resume: () => Promise<void> }[] = [];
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
  const later: FakeTrack[][] = [];
  const live2 = () => later[0] ?? [];
  const types: string[] = [];
  const refused: string[] = [];
  let regrant: () => void = () => {};
  let asks = 0;
  const askAgain = (): Promise<MediaStream> => {
    if (again === "denied") return Promise.reject(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
    const tracks = [fakeTrack()];
    const stream = { getTracks: () => tracks } as unknown as MediaStream;
    const hand = () => (later.push(tracks), stream);
    if (again === "slow") return new Promise<MediaStream>((resolve) => (regrant = () => resolve(hand())));
    return Promise.resolve(hand());
  };
  const asked = new Promise<MediaStream>((resolve, reject) => {
    grant = () => (media === "denied" || media === "first-denied" ? reject(Object.assign(new Error("denied"), { name: "NotAllowedError" })) : media === "dismissed" ? reject(Object.assign(new Error("dismissed"), { name: "AbortError" })) : resolve(stream));
  });
  asked.catch(() => {});
  const deps: HandsFreeDeps = {
    media: { devices: { getUserMedia: () => (asks++ === 0 ? asked : askAgain()) }, streaming: media !== "unsupported" },
    openAudio: () => {
      order.push("openAudio");
      const a = { state: startState, closes: 0, on: [] as (() => void)[], resume: () => Promise.resolve() };
      audios.push(a);
      const resume = resumable(a);
      a.resume = resume;
      if (contexts === "suspended") void resume();
      return {
        get state() {
          return a.state;
        },
        resume,
        suspend: () => {
          if (a.state !== "running") return;
          a.state = "suspended";
          a.on.forEach((fn) => fn());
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
    open: (_target, replyStream) => {
      const s = new FakeSocket();
      s.replyStream = replyStream ?? "";
      sockets.push(s);
      return s;
    },
    openPlayback: () => (playbacks++, {
      get state() {
        return player.state;
      },
      resume: (() => {
        const resume = resumable(player);
        if (contexts === "suspended") void resume();
        return resume;
      })(),
      outputLatencyMs: 20,
      now: playNow,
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
    capture: (_s, onFrame, audio) => {
      const cap: Capture = { stop: () => captureStops++ };
      const a = audios.at(-1);
      if (a && audio && a.state === "suspended") void a.resume();
      if (a && audio && a.state === "suspended")
        return new Promise<Capture>((resolve) => a.on.push(() => {
          if (a.state !== "running") return;
          push = onFrame;
          resolve(cap);
        }));
      push = onFrame;
      if (captureMode === "fails") return Promise.reject(Object.assign(new Error("worklet"), { name: "AbortError" }));
      if (captureMode === "slow") return new Promise<Capture>((resolve) => (captured = () => resolve(cap)));
      if (captureMode === "first-fails-late" && captures++ === 0) return new Promise<Capture>((_resolve, reject) => (failCapture = () => reject(Object.assign(new Error("worklet"), { name: "AbortError" }))));
      return Promise.resolve(cap);
    },
    refused: (code) => refused.push(code),
    audioSession: (type) => {
      types.push(type);
      const on = type === "play-and-record" ? true : type === "auto" ? false : type;
      order.push("recording " + on);
      recording.push(on);
      own?.(type);
    },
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
        hf.on("home/abc", { sent: (m, t) => sent.push([m, t]), keep: (t) => kept.push(t) }, step.turn ?? -1, step.plan);
        return;
      case "grant":
        grant();
        await flush();
        await flush();
        return;
      case "open": {
        const s = sockets[step.sock ?? 0]!;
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
        await flush();
        await flush();
        return;
      }
      case "tap-to-start":
        gesture = true;
        hf.resumeAudio();
        gesture = false;
        await flush();
        await flush();
        return;
      case "regrant":
        regrant();
        await flush();
        await flush();
        return;
      case "track2":
        later.at(-1)?.[0]?.fire(step.reason ?? "ended");
        return;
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
      tracks2: live2().map((t) => t.readyState),
      streams: sockets.map((x) => x.replyStream),
      capture: snap.capture,
      needsTap: snap.needsTap,
      made: audios.length + playbacks,
      contexts: [...audios.map((x) => x.state), player.state],
      micTracks: [...live, ...later.flat()].map((t) => t.readyState),
      asks,
      types,
      refused,
      watchdogs: timers.filter((t) => t.ms === STALL_MS && !t.gone).length,
      watching,
      end: snap.end,
      ends: snap.ends,
      sockets: sockets.length,
    };
  };
  return { run, seen };
}
