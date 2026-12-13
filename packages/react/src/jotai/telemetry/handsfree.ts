import { childOf, logEvent, nanos, newTrace, recordSpan, type AttrValue, type SpanIds } from "./trace";

export type StopReason = "user" | "silence" | "hidden" | "error" | "timeout" | "drop";
export type TurnOutcome = "sent" | "cleared" | "error";
export type CloseClass = "normal" | "server" | "network" | "auth";

export interface CaptureInfo {
  readonly kind: "worklet" | "script" | "recorder";
  readonly mime: string;
  readonly sampleRate: number;
  readonly contextState: string;
  readonly recorderState: string;
}

export interface CloseInfo {
  readonly code: number;
  readonly reason: string;
  readonly wasClean: boolean;
}

export interface HandsFreeProbe {
  begin(target: string): void;
  micGranted(): void;
  micDenied(err: unknown): void;
  captureStarted(info: CaptureInfo): void;
  audioState(state: string): void;
  captured(): void;
  frameSent(bytes: number): void;
  socketOpen(): void;
  socketClose(close: CloseInfo): void;
  ready(source: string): void;
  partial(msg: number): void;
  check(msg: number, p: number, ms: number, threshold: number, words?: number, late?: boolean): void;
  unsent(msg: number, words: number, reason: UnsentReason): void;
  sent(msg: number): void;
  cleared(msg: number): void;
  done(msg: number): void;
  failed(code: string, msg: number): void;
  end(reason: StopReason): void;
}

export type UnsentReason = "no" | "late-changed" | "ended" | "muted" | "send-failed";

export interface ProbeClock {
  now(): number;
}

export interface Device {
  readonly standalone: boolean;
  readonly ua: string;
  readonly rev: string;
}

declare const __FIG_REV__: string | undefined;

export function uaToken(ua: string): string {
  const ios = /(?:iPhone|iPad|iPod).*? OS (\d+)[_.](\d+)/.exec(ua);
  const android = /Android (\d+)(?:\.(\d+))?/.exec(ua);
  const mac = /Mac OS X (\d+)[_.](\d+)/.exec(ua);
  const os = ios
    ? "ios-" + ios[1] + "." + ios[2]
    : android
      ? "android-" + android[1] + (android[2] ? "." + android[2] : "")
      : /Windows/.test(ua)
        ? "windows"
        : mac
          ? "mac-" + mac[1] + "." + mac[2]
          : /Linux/.test(ua)
            ? "linux"
            : "other";
  const browser = /Edg\/(\d+)/.exec(ua)
    ? "edge-" + /Edg\/(\d+)/.exec(ua)![1]
    : /(?:Firefox|FxiOS)\/(\d+)/.exec(ua)
      ? "firefox-" + /(?:Firefox|FxiOS)\/(\d+)/.exec(ua)![1]
      : /(?:Chrome|CriOS)\/(\d+)/.exec(ua)
        ? "chrome-" + /(?:Chrome|CriOS)\/(\d+)/.exec(ua)![1]
        : /Version\/(\d+)(?:\.\d+)*.*Safari/.exec(ua)
          ? "safari-" + /Version\/(\d+)/.exec(ua)![1]
          : /AppleWebKit/.test(ua)
            ? "webkit"
            : "other";
  return os + "-" + browser;
}

export function browserDevice(): Device {
  const nav = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { standalone?: boolean });
  const standalone =
    nav?.standalone === true || (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches);
  return {
    standalone,
    ua: uaToken(nav?.userAgent ?? ""),
    rev: typeof __FIG_REV__ === "string" && /^[0-9a-f]{7,40}$|^dirty$/.test(__FIG_REV__) ? __FIG_REV__ : "unknown",
  };
}

export function closeClass(code: number): CloseClass {
  if (code === 1000) return "normal";
  if (code === 4401 || code === 4403 || code === 1008) return code === 1008 ? "server" : "auth";
  if (code === 1001 || code === 1005 || code === 1006 || code === 1015) return "network";
  return "server";
}

export function closeReason(reason: string): string {
  if (!reason) return "none";
  return /^[a-z][a-z0-9-]{0,31}$/.test(reason) ? reason : "other";
}

const STAGE: Record<string, string> = {
  "bad-aria": "socket",
  unknown: "socket",
  "bad-request": "socket",
  busy: "socket",
  unreachable: "socket",
  stop: "socket",
  speech: "stt",
  idle: "stt",
  "too-long": "stt",
  decide: "decide",
  send: "send",
  capture: "capture",
  "no-ready": "socket",
  interrupted: "capture",
};

const sessionHex = (): string => newTrace().spanId;

interface Turn {
  readonly n: number;
  readonly ids: SpanIds;
  readonly start: string;
  readonly opened: number;
  partials: number;
  sendMs: number;
  firstAt: number;
  lastPartialAt: number;
  decideMs: number;
}

export class OtlpHandsFreeProbe implements HandsFreeProbe {
  private ids: SpanIds | null = null;
  private start = "";
  private session = "";
  private aria = "";
  private began = 0;
  private captureAt = 0;
  private socketAt = 0;
  private opened = false;
  private closed = false;
  private firstFrame = false;
  private frames = 0;
  private bytes = 0;
  private turns = 0;
  private partials = 0;
  private turn: Turn | null = null;
  private turnFrom = 0;
  private closeCode = 0;
  private failure = "";

  constructor(
    private readonly clock: ProbeClock = { now: () => performance.now() },
    private readonly device: () => Device = browserDevice,
  ) {}

  private common(extra: Record<string, AttrValue> = {}): Record<string, AttrValue> {
    return { "handsfree.session": this.session, ...(this.turn ? { "handsfree.turn": this.turn.n } : {}), ...extra };
  }

  private ariaAttr(): Record<string, AttrValue> {
    return this.aria ? { "figaro.aria": this.aria } : {};
  }

  private log(severity: "INFO" | "WARN" | "ERROR", body: string, extra: Record<string, AttrValue> = {}): void {
    if (!this.ids) return;
    logEvent(severity, body, this.common(extra), this.turn ? this.turn.ids : this.ids);
  }

  private since(t: number): number {
    return Math.max(0, Math.round(this.clock.now() - t));
  }

  begin(target: string): void {
    if (this.ids) this.end("user");
    this.ids = newTrace();
    this.start = nanos();
    this.session = sessionHex();
    const id = target.slice(target.lastIndexOf("/") + 1);
    this.aria = /^[0-9a-f]{32}$/.test(id) ? id : "";
    this.began = this.socketAt = this.turnFrom = this.clock.now();
    this.captureAt = 0;
    this.opened = this.closed = this.firstFrame = false;
    this.frames = this.bytes = this.turns = this.partials = this.closeCode = 0;
    this.turn = null;
    this.failure = "";
  }

  micGranted(): void {}

  micDenied(err: unknown): void {
    const type = err instanceof Error && /^[A-Za-z][A-Za-z0-9_.]{0,63}$/.test(err.name) ? err.name : "Error";
    this.failure = type;
    this.log("WARN", "handsfree.mic.denied", { "error.type": type });
  }

  captureStarted(info: CaptureInfo): void {
    if (!this.ids) return;
    this.captureAt = this.turnFrom = this.clock.now();
    const d = this.device();
    this.log("INFO", "handsfree.mic.start", {
      ...this.ariaAttr(),
      "figchat.standalone": d.standalone,
      "figchat.ua": d.ua,
      "figchat.rev": d.rev,
      "handsfree.mime": info.mime,
      "handsfree.recorder_state": info.recorderState,
      "handsfree.audio_context_state": info.contextState,
      "handsfree.ask_ms": this.since(this.began),
    });
    this.log("INFO", "handsfree.capture.start", {
      "handsfree.capture_kind": info.kind,
      "handsfree.audio_context_state": info.contextState,
      "handsfree.sample_rate": info.sampleRate,
    });
  }

  audioState(state: string): void {
    if (!this.ids || state === "running" || state === "closed") return;
    this.log("WARN", "handsfree.audio.suspended", { "handsfree.audio_context_state": state });
  }

  captured(): void {
    if (!this.ids || this.firstFrame) return;
    this.firstFrame = true;
    this.log("INFO", "handsfree.capture.first_frame", { "handsfree.first_frame_ms": this.since(this.captureAt || this.began) });
  }

  frameSent(bytes: number): void {
    this.frames++;
    this.bytes += bytes;
  }

  socketOpen(): void {
    if (!this.ids) return;
    this.opened = true;
    this.log("INFO", "handsfree.socket.open", { "handsfree.connect_ms": this.since(this.socketAt), "handsfree.attempt": 1 });
  }

  socketClose(close: CloseInfo): void {
    if (!this.ids || this.closed) return;
    this.closed = true;
    this.closeCode = close.code;
    const counts = { "handsfree.frames_sent": this.frames, "handsfree.bytes_sent": this.bytes };
    this.log("INFO", "handsfree.socket.close", {
      "ws.close_code": close.code,
      "handsfree.close_class": closeClass(close.code),
      "handsfree.close_clean": close.wasClean,
      "handsfree.close_reason": closeReason(close.reason),
      ...counts,
    });
    if (this.opened && this.frames === 0) this.log("WARN", "handsfree.socket.silent", { "ws.close_code": close.code, ...counts });
  }

  ready(source: string): void {
    this.log("INFO", "handsfree.ready", { "handsfree.stop_source": source === "form" ? "form" : "default" });
  }

  private ensureTurn(msg: number): Turn | null {
    if (!this.ids) return null;
    if (this.turn && this.turn.n === msg) return this.turn;
    if (this.turn) this.closeTurn("cleared");
    this.turn = {
      n: msg,
      ids: childOf(this.ids),
      start: nanos(),
      opened: this.turnFrom,
      partials: 0,
      sendMs: 0,
      firstAt: 0,
      lastPartialAt: 0,
      decideMs: 0,
    };
    return this.turn;
  }

  partial(msg: number): void {
    const t = this.ensureTurn(msg);
    if (!t) return;
    t.partials++;
    this.partials++;
    t.lastPartialAt = this.clock.now();
    if (t.partials === 1) {
      t.firstAt = t.lastPartialAt;
      this.log("INFO", "handsfree.partial.first", { "handsfree.ttfp_ms": Math.round(t.firstAt - t.opened) });
    }
  }

  check(msg: number, p: number, ms: number, threshold: number, words?: number, late?: boolean): void {
    const t = this.ensureTurn(msg);
    if (!t) return;
    t.decideMs = Math.round(ms);
    this.log("INFO", "handsfree.decide", {
      "handsfree.decision": p >= threshold ? "send" : "wait",
      "handsfree.decide_ms": Math.round(ms),
      "handsfree.p": Math.max(0, Math.min(1000, Math.round(p * 1000))),
      ...(typeof words === "number" && Number.isInteger(words) && words >= 0 ? { "handsfree.check.words": Math.min(100000, words) } : {}),
      ...(late === true ? { "handsfree.check.late": true } : {}),
    });
  }

  unsent(msg: number, words: number, reason: UnsentReason): void {
    if (!this.ids) return;
    this.log("INFO", "handsfree.unsent", {
      "handsfree.unsent.reason": reason,
      "handsfree.unsent.words": Math.max(0, Math.min(100000, Math.round(words))),
    });
    void msg;
  }

  sent(msg: number): void {
    if (!this.ids) return;
    if (this.turn && this.turn.n > msg) {
      this.turns++;
      logEvent("INFO", "handsfree.sent", { "handsfree.session": this.session, "handsfree.turn": msg, ...this.ariaAttr(), "handsfree.send_ms": 0 }, this.ids);
      return;
    }
    const t = this.ensureTurn(msg);
    if (!t) return;
    t.sendMs = t.lastPartialAt ? this.since(t.lastPartialAt) : 0;
    this.log("INFO", "handsfree.sent", { ...this.ariaAttr(), "handsfree.send_ms": t.sendMs });
    this.turns++;
    this.closeTurn("sent");
    this.turnFrom = this.clock.now();
  }

  cleared(msg: number): void {
    if (this.turn && this.turn.n === msg) this.closeTurn("cleared");
    this.turnFrom = this.clock.now();
  }

  done(msg: number): void {
    if (!this.ids) return;
    this.log("INFO", "handsfree.final", { "handsfree.partials": this.turn && this.turn.n === msg ? this.turn.partials : 0, "handsfree.audio_ms": Math.round(this.bytes / 32) });
    if (this.turn) this.closeTurn("cleared");
  }

  failed(code: string, msg: number): void {
    if (!this.ids) return;
    const type = /^[a-z][a-z0-9-]{0,31}$/.test(code) ? code : "unknown";
    this.failure = type;
    const known = Object.hasOwn(STAGE, type) ? type : "unknown";
    this.log("ERROR", "handsfree.error", { "error.type": type, "handsfree.stage": STAGE[known] ?? "socket", "handsfree.error_code": known });
    if (this.turn && this.turn.n === msg) this.closeTurn("error");
  }

  private closeTurn(outcome: TurnOutcome): void {
    const t = this.turn;
    if (!t || !this.ids) return;
    this.turn = null;
    recordSpan({
      name: "handsfree.turn",
      ids: t.ids,
      parentSpanId: this.ids.spanId,
      startTimeUnixNano: t.start,
      attributes: {
        "handsfree.session": this.session,
        "handsfree.turn": t.n,
        "handsfree.outcome": outcome,
        "handsfree.partials": t.partials,
        "handsfree.ttfp_ms": t.firstAt ? Math.round(t.firstAt - t.opened) : 0,
        "handsfree.decide_ms": t.decideMs,
        "handsfree.send_ms": t.sendMs,
      },
      ...(outcome === "error" ? { failed: "error" } : {}),
    });
  }

  end(reason: StopReason): void {
    const ids = this.ids;
    if (!ids) return;
    if (this.turn) this.closeTurn(reason === "error" ? "error" : "cleared");
    const counts = { "handsfree.frames_sent": this.frames, "handsfree.bytes_sent": this.bytes };
    this.log("INFO", "handsfree.mic.stop", { "handsfree.stop_reason": reason, ...counts });
    const silent = this.opened && this.frames === 0;
    const d = this.device();
    recordSpan({
      name: "handsfree.session",
      ids,
      startTimeUnixNano: this.start,
      attributes: {
        "figchat.action": "handsfree",
        "handsfree.session": this.session,
        ...this.ariaAttr(),
        "figchat.standalone": d.standalone,
        "figchat.ua": d.ua,
        "figchat.rev": d.rev,
        "handsfree.stop_reason": reason,
        "handsfree.sent": this.turns,
        "handsfree.partials": this.partials,
        "ws.close_code": this.closeCode,
        ...counts,
        ...(this.failure ? { "error.type": this.failure } : {}),
      },
      ...(reason === "error" || reason === "drop" || silent ? { failed: reason === "error" || reason === "drop" ? reason : "silent" } : {}),
    });
    this.ids = null;
  }
}

export const NO_PROBE: HandsFreeProbe = {
  begin() {},
  micGranted() {},
  micDenied() {},
  captureStarted() {},
  audioState() {},
  captured() {},
  frameSent() {},
  socketOpen() {},
  socketClose() {},
  ready() {},
  partial() {},
  check() {},
  unsent() {},
  sent() {},
  cleared() {},
  done() {},
  failed() {},
  end() {},
};

export function guardProbe(probe: HandsFreeProbe): HandsFreeProbe {
  const safe = {} as Record<keyof HandsFreeProbe, (...args: never[]) => void>;
  for (const name of Object.keys(NO_PROBE) as (keyof HandsFreeProbe)[]) {
    safe[name] = (...args: never[]) => {
      try {
        (probe[name] as (...a: never[]) => void).apply(probe, args);
      } catch {
        return;
      }
    };
  }
  return safe as unknown as HandsFreeProbe;
}
