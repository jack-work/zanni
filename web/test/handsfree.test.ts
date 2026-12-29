import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OtlpHandsFreeProbe, uaToken, type HandsFreeProbe } from "../../packages/react/src/jotai/telemetry/handsfree";
import { configureTraces, flushTraces } from "../../packages/react/src/jotai/telemetry/trace";
import fixture from "./fixtures/handsfree-wire.json";
import { HandsFree, STALL_MS, handsFreeSocketUrl, probeHandsFree, type Capture, type EndReason, type HandsFreeDeps, type HandsFreeSnapshot, type SocketLike } from "../../packages/react/src/jotai/lib/handsfree";

class FakeSocket implements SocketLike {
  binaryType = "blob";
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev?: { code?: number; reason?: string; wasClean?: boolean }) => void) | null = null;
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

type Step = { do: string; n?: number; frame?: unknown; data?: string; code?: number; reason?: string; ms?: number; sock?: number };
type Row = { name: string; media?: "denied" | "unsupported"; capture?: "slow" | "fails"; open?: "throws"; probe?: "throws"; context?: string; target?: string; steps: Step[]; expect: Record<string, unknown> };

type Otlp = { key: string; value: { stringValue?: string; intValue?: string; boolValue?: boolean } };
let posted: { url: string; body: any }[] = [];
const flat = (attrs: Otlp[]) =>
  Object.fromEntries(attrs.map((a) => [a.key, a.value.stringValue ?? (a.value.intValue !== undefined ? Number(a.value.intValue) : a.value.boolValue)]));

beforeEach(() => {
  posted = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      posted.push({ url, body: JSON.parse(init.body as string) });
      return new Response("{}", { status: 200 });
    }),
  );
  configureTraces("otel");
});

afterEach(() => {
  configureTraces(null);
  vi.unstubAllGlobals();
});

function telemetry() {
  flushTraces();
  const logs = posted
    .filter((p) => p.url.endsWith("/v1/logs"))
    .flatMap((p) => p.body.resourceLogs.flatMap((r: any) => r.scopeLogs.flatMap((s: any) => s.logRecords)))
    .map((l: any) => ({ body: l.body.stringValue as string, severity: l.severityText as string, attrs: flat(l.attributes) }));
  const spans = posted
    .filter((p) => p.url.endsWith("/v1/traces"))
    .flatMap((p) => p.body.resourceSpans.flatMap((r: any) => r.scopeSpans.flatMap((s: any) => s.spans)))
    .map((sp: any) => ({ name: sp.name as string, status: sp.status.code === 2 ? "error" : "ok", attrs: flat(sp.attributes) }));
  const session = spans.find((sp) => sp.name === "handsfree.session");
  return {
    events: logs.map((l) => (l.severity === "INFO" ? l.body : l.body + " " + l.severity)),
    attrs: Object.fromEntries(logs.map((l) => [l.body, l.attrs])),
    session: session ? { status: session.status, ...session.attrs } : null,
    turns: spans.filter((sp) => sp.name === "handsfree.turn").map((sp) => sp.attrs["handsfree.outcome"]),
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function rig(media: Row["media"], captureMode: Row["capture"], context = "running", target = "home/c0ffee01c0ffee01c0ffee01c0ffee01", openMode?: Row["open"], probeMode?: Row["probe"]) {
  const recording: (boolean | string)[] = [];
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
  const probe = (): HandsFreeProbe =>
    probeMode === "throws"
      ? (new Proxy({}, { get: () => () => { throw new Error("probe"); } }) as HandsFreeProbe)
      : new OtlpHandsFreeProbe({ now: () => clock }, () => ({ standalone: true, ua: "ios-26.1-safari", rev: "c0ffee1" }));
  const order: string[] = [];
  let captureStops = 0;
  let captured: () => void = () => {};
  let exit: (reason: EndReason) => void = () => {};
  let watching = 0;
  const audioOn: (() => void)[] = [];
  const audio = { state: context, closes: 0, fire: () => audioOn.forEach((fn) => fn()) };
  const sockets: FakeSocket[] = [];
  const timers: { fn: () => void; ms: number }[] = [];
  const sent: [number, string][] = [];
  const kept: string[] = [];
  let push: (pcm: ArrayBuffer, level: number) => void = () => {};
  let grant: () => void = () => {};
  const stream = { getTracks: () => live } as unknown as MediaStream;
  const asked = new Promise<MediaStream>((resolve, reject) => {
    grant = () => (media === "denied" ? reject(Object.assign(new Error("denied"), { name: "NotAllowedError" })) : resolve(stream));
  });
  asked.catch(() => {});
  const deps: HandsFreeDeps = {
    media: { devices: { getUserMedia: () => asked }, streaming: media !== "unsupported" },
    openAudio: () => (order.push("openAudio"), {
      get state() {
        return audio.state;
      },
      close: () => {
        audio.closes++;
        audio.state = "closed";
      },
      addEventListener: (_type: "statechange", fn: () => void) => audioOn.push(fn),
    }),
    watch: (fn) => {
      exit = fn;
      watching++;
      return () => {
        watching--;
        exit = () => {};
      };
    },
    open: () => {
      if (openMode === "throws") throw new SyntaxError("bad url");
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    capture: (_s, onFrame) => {
      push = onFrame;
      const cap: Capture = {
        stop: () => captureStops++,
        info: { kind: "worklet", mime: "pcm-s16le", sampleRate: 48000, contextState: context, recorderState: "none" },
      };
      if (captureMode === "fails") return Promise.reject(Object.assign(new Error("worklet"), { name: "AbortError" }));
      if (captureMode === "slow") return new Promise<Capture>((resolve) => (captured = () => resolve(cap)));
      return Promise.resolve(cap);
    },
    audioSession: (type) => {
      const on = type === "play-and-record" ? true : type === "auto" ? false : type;
      order.push("recording " + on);
      recording.push(on);
    },
    now: () => clock,
    setTimeout: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimeout: () => {},
    openPlayback: () => null,
    openSay: () => new FakeSocket(),
    probe,
  };
  const hf = new HandsFree(deps);
  const sock = () => sockets[0];
  const run = async (step: Step) => {
    clock += 100;
    switch (step.do) {
      case "wait":
        clock += step.ms ?? 0;
        return;
      case "on":
        hf.on(target, { sent: (m, t) => sent.push([m, t]), keep: (t) => kept.push(t) });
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
        for (let i = 0; i < (step.n ?? 1); i++) push(new ArrayBuffer(1280), 0.5);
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
        s.onclose?.(step.code === undefined ? undefined : { code: step.code, reason: step.reason ?? "", wasClean: step.code === 1000 });
        return;
      }
      case "timeout":
        timers.filter((t) => t.ms !== STALL_MS).at(-1)?.fn();
        return;
      case "track":
        live[0]!.fire(step.reason ?? "mute");
        return;
      case "context":
        audio.state = step.reason ?? "interrupted";
        audio.fire();
        return;
      case "stall":
        clock += step.n ?? 2000;
        timers.filter((t) => t.ms === STALL_MS).at(-1)?.fn();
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
      order,
      audio: audio.state,
      audioCloses: audio.closes,
      watching,
      end: snap.end,
      ends: snap.ends,
      sockets: sockets.length,
      ...telemetry(),
    };
  };
  return { run, seen };
}

const allowed = (fixture as unknown as { allowed: { common: string[]; events: Record<string, string[]>; shapes: Record<string, string> } }).allowed;

function fits(shape: string, v: unknown): boolean {
  if (shape.startsWith("enum:")) return typeof v === "string" && shape.slice(5).split("|").includes(v);
  switch (shape) {
    case "session":
      return typeof v === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(v);
    case "hex16":
      return typeof v === "string" && /^[0-9a-f]{16}$/.test(v);
    case "hex32":
      return typeof v === "string" && /^[0-9a-f]{32}$/.test(v);
    case "token":
      return typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9_.;=/+-]{0,63}$/.test(v);
    case "bool":
      return typeof v === "boolean";
    case "int":
      return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 2 ** 40;
    case "permille":
      return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1000;
    case "closecode":
      return typeof v === "number" && (v === 0 || (v >= 1000 && v <= 4999));
  }
  return false;
}

function outsideTheSet(): string[] {
  const out: string[] = [];
  const check = (event: string, attrs: Otlp[]) => {
    const keys = new Set([...allowed.common, ...(allowed.events[event] ?? [])]);
    if (!allowed.events[event]) out.push(event + ": not an allowed event");
    for (const a of attrs) {
      const v = a.value.stringValue ?? (a.value.intValue !== undefined ? Number(a.value.intValue) : a.value.boolValue);
      if (!keys.has(a.key)) out.push(event + ": key " + a.key);
      else if (!fits(allowed.shapes[a.key] ?? "", v)) out.push(event + ": " + a.key + "=" + JSON.stringify(v));
    }
  };
  for (const p of posted) {
    for (const r of p.body.resourceLogs ?? []) for (const sc of r.scopeLogs) for (const l of sc.logRecords) check(l.body.stringValue, l.attributes);
    for (const r of p.body.resourceSpans ?? []) for (const sc of r.scopeSpans) for (const sp of sc.spans) check("span:" + sp.name, sp.attributes);
  }
  return out;
}

describe("hands-free wire (fixtures/handsfree-wire.json)", () => {
  for (const row of fixture.rows as Row[]) {
    it(row.name, async () => {
      const r = rig(row.media, row.capture, row.context, row.target, row.open, row.probe);
      for (const step of row.steps) await r.run(step);
      const got = r.seen() as Record<string, unknown>;
      const partial = new Set(["attrs", "session"]);
      const picked = Object.fromEntries(Object.keys(row.expect).filter((k) => !partial.has(k)).map((k) => [k, got[k]]));
      expect(picked).toEqual(Object.fromEntries(Object.entries(row.expect).filter(([k]) => !partial.has(k))));
      for (const k of partial) if (k in row.expect) expect(got[k]).toMatchObject(row.expect[k] as object);
      const told = row.steps.flatMap((st) => [(st.frame as { text?: unknown } | undefined)?.text, (st.frame as { kept?: unknown } | undefined)?.kept, st.reason]);
      for (const words of told) if (typeof words === "string" && words.includes(" ")) expect(JSON.stringify(posted)).not.toContain(words);
      expect(outsideTheSet()).toEqual([]);
      const named = (row.target ?? "").split("/").pop() ?? "";
      if (named && !/^[0-9a-f]{32}$/.test(named)) expect(JSON.stringify(posted)).not.toContain(named);
    });
  }
  for (const u of (fixture as unknown as { uas: { ua: string; token: string }[] }).uas) {
    it("user agent token " + (u.token || "(empty)"), () => {
      expect(uaToken(u.ua)).toBe(u.token);
    });
  }
  for (const o of (fixture as unknown as { offers: { name: string; say: unknown[] | "close"; upgrade?: unknown[] | "close" | "timeout"; expect: Record<string, unknown> }[] }).offers) {
    it("capability probe: " + o.name, async () => {
      const timers: (() => void)[] = [];
      let upgraded: FakeSocket | null = null;
      const feed = (s: FakeSocket, script: unknown[] | "close" | "timeout" | undefined) => {
        queueMicrotask(() => {
          if (script === "close") s.onclose?.({ code: 1006, reason: "", wasClean: false });
          else if (script === "timeout") timers.forEach((fn) => fn());
          else for (const f of script ?? []) s.onmessage?.({ data: JSON.stringify(f) });
        });
        return s;
      };
      const offered = await probeHandsFree(
        () => feed(new FakeSocket(), o.say),
        () => (upgraded = feed(new FakeSocket(), o.upgrade)),
        (fn) => (timers.push(fn), timers.length),
        () => {},
      );
      const got: Record<string, unknown> = { offered, upgraded: upgraded !== null };
      if ("cancel" in o.expect) got.cancel = (upgraded as FakeSocket | null)?.sent.some((x) => typeof x === "string" && x.includes('"cancel"')) ?? false;
      expect(got).toEqual(o.expect);
    });
  }
  for (const u of fixture.urls as { stt: string; aria: string; lang: string; base: string; url: string; reply_stream?: "fill" | "retire" }[]) {
    it("socket url for " + u.stt + " at " + u.base + (u.reply_stream ? " with reply_stream " + u.reply_stream : ""), () => {
      expect(handsFreeSocketUrl(u.stt, u.aria, u.lang, u.base, u.reply_stream).href).toBe(u.url);
    });
  }
});
