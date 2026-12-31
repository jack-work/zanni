import { describe, expect, it } from "vitest";
import fixture from "./fixtures/speech-live-words.json";
import { FRAME_BYTES, LiveWords, type LiveWordsDeps, type Opened, type SocketLike } from "../src/speech/live-words";

interface Want {
  readonly state: string;
  readonly firm?: string;
  readonly pale?: string;
  readonly note?: string;
  readonly quiet?: boolean;
  readonly said?: readonly string[];
  readonly sentBytes?: number;
  readonly microphone?: string;
}

class Service implements SocketLike {
  binaryType = "blob";
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readonly said: string[] = [];
  bytes = 0;
  send(data: string | ArrayBuffer) {
    if (typeof data === "string") this.said.push((JSON.parse(data) as { type: string }).type);
    else this.bytes += data.byteLength;
  }
  close() {
    this.readyState = 3;
  }
  tell(frame: object) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
}

const settle = () => new Promise((done) => setTimeout(done, 0));

function bench(sessionMs = 300000) {
  const sockets: Service[] = [];
  const timers = new Map<number, { fn: () => void; at: number }>();
  const open = { track: 0, graph: 0, audio: 0, watch: 0, light: false, session: false };
  let clock = 0;
  let ids = 0;
  let hear: (pcm: ArrayBuffer, level: number) => void = () => {};
  let leave: (why: "hidden" | "gone") => void = () => {};
  let taken: () => void = () => {};
  let answer: { allow(): void; refuse(name: string): void } = { allow() {}, refuse() {} };
  const stream = () => {
    open.track++;
    return { getTracks: () => [{ stop: () => void open.track--, addEventListener: (_: string, fn: () => void) => void (taken = fn) }] } as unknown as MediaStream;
  };
  const deps: LiveWordsDeps = {
    media: {
      streaming: true,
      devices: {
        getUserMedia: () => new Promise((yes, no) => {
          answer = { allow: () => yes(stream()), refuse: (name) => no(Object.assign(new Error("refused"), { name })) };
        }),
      },
    },
    now: () => clock,
    sessionMs: () => sessionMs,
    open: () => {
      sockets.push(new Service());
      return sockets.at(-1)!;
    },
    openAudio: () => {
      open.audio++;
      return { close: () => Promise.resolve(void open.audio--) } as unknown as AudioContext;
    },
    capture: (_stream, onFrame) => {
      open.graph++;
      hear = onFrame;
      return Promise.resolve({ stop: () => void open.graph-- });
    },
    recording: (on) => void (open.session = on),
    awake: (on) => void (open.light = on),
    watch: (fn) => {
      open.watch++;
      leave = fn;
      return () => void open.watch--;
    },
    level: () => {},
    setTimeout: (fn, ms) => {
      timers.set(++ids, { fn, at: clock + ms });
      return ids;
    },
    clearTimeout: (id) => void timers.delete(id as number),
  };
  const words = new LiveWords(deps);
  const run = (id: number) => {
    const timer = timers.get(id)!;
    timers.delete(id);
    clock = Math.max(clock, timer.at);
    timer.fn();
  };
  const pass = (ms: number) => {
    const until = clock + ms;
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      run(due[0]);
    }
    clock = until;
  };
  const load = (opened: () => Opened) => words.openFile(async () => opened());
  const steps: Record<string, (arg: string) => void> = {
    record: () => words.record(),
    stop: () => words.stop(),
    clear: () => words.clear(),
    hide: () => leave("hidden"),
    gone: () => leave("gone"),
    allow: () => answer.allow(),
    refuse: (name) => answer.refuse(name),
    taken: () => taken(),
    hear: (seconds) => {
      for (let i = 0; i < Number(seconds) * 5; i++) hear(new ArrayBuffer(FRAME_BYTES), 0.5);
    },
    ready: () => sockets.at(-1)!.tell({ type: "ready" }),
    partial: (text) => sockets.at(-1)!.tell({ type: "partial", text }),
    final: (text) => sockets.at(-1)!.tell({ type: "final", text }),
    done: (text) => sockets.at(-1)!.tell({ type: "done", text }),
    error: (code) => sockets.at(-1)!.tell({
      type: "error", code, text: `gateway: ${code}`, error: code, ...(code === "day-limit" ? { limit: 18000000, used: 18000000 } : {}),
    }),
    refused: (error) => sockets.at(-1)!.tell({ error, limit: 18000000, used: 18000000 }),
    drop: () => sockets.at(-1)!.onclose?.(),
    wait: (ms) => pass(Number(ms)),
    file: (seconds) => load(() => ({ frames: Array.from({ length: Number(seconds) * 5 }, () => new ArrayBuffer(FRAME_BYTES)) })),
    "text-file": (text) => load(() => ({ text })),
    "broken-file": () => load(() => {
      throw new Error("This file is not a recording this browser can read.");
    }),
  };
  return {
    words,
    open,
    sockets,
    async take(step: string) {
      const [name, ...rest] = step.split(" ");
      steps[name!]!(rest.join(" "));
      await settle();
    },
  };
}

const CLOSED = { track: 0, graph: 0, audio: 0, watch: 0, light: false, session: false };

describe("live words (fixtures/speech-live-words.json)", () => {
  for (const row of fixture.rows as { name: string; steps: string[]; session_ms?: number; want: Want }[]) {
    it(row.name, async () => {
      const b = bench(row.session_ms);
      for (const step of row.steps) await b.take(step);
      const { said, sentBytes, microphone, ...page } = row.want;
      expect(b.words.snapshot()).toMatchObject(page);
      if (said) expect(b.sockets.at(-1)!.said).toEqual(said);
      if (sentBytes !== undefined) expect(b.sockets.at(-1)!.bytes).toBe(sentBytes);
      if (microphone === "closed" || page.state === "idle") expect(b.open).toEqual(CLOSED);
      if (page.state === "recording") expect(b.open).toEqual({ track: 1, graph: 1, audio: 1, watch: 1, light: true, session: true });
    });
  }
});
