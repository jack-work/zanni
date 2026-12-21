import { settleSpeakFor } from "../telemetry/trace";
import type { AudioSession } from "./audio-session";
import type { InputSpeech, SpeechIdentity, SpeechChunk, SpeechFault, SpeechSession, SpeechStart, SpeechTransport, VocePlayer, VoceApi } from "../audio/types";

export interface SpokenNode {
  readonly turn: number;
  readonly node: number;
  readonly chars: number | undefined;
}

export interface HubDeps {
  readonly doc: Document;
  readonly voce: VoceApi;
  readonly session: AudioSession;
  readonly played: Map<string, Played>;
  audioSrc(key: string): string;
  audioStatus(key: string): Promise<number>;
  speaking(s: SpokenNode | null): void;
  slot(turn: number, node: number): HTMLElement | null;
  firstSlot(turn: number): HTMLElement | null;
  inputSlot?(turn: number, part: number): HTMLElement | null;
  inputReady?(ready: boolean): void;
  wait(ms: number): Promise<void>;
  note(text: string): void;
  hidden?(): boolean;
}

export function faultWords(code: SpeechFault): string {
  switch (code) {
    case "bad-turn":
      return "No such turn to play.";
    case "bad-selector":
      return "That message is not available to read aloud.";
    case "open":
      return "That turn is still running.";
    case "silent":
      return "That turn has nothing to say.";
    case "busy":
      return "Speech is busy. Try again.";
    default:
      return "Speech is unavailable.";
  }
}

const SLOT_WAIT_MS = 3000;
const SLOT_POLL_MS = 40;
const ACTIVE = new Set(["live", "draining", "playing", "loading"]);
type FeedKey = string | number;
type Target = SpeechIdentity & { readonly turn: number };

function inputOf(target: SpeechIdentity): InputSpeech | undefined {
  return target.source === "input" && target.from === 0 && Number.isSafeInteger(target.part) && target.part! >= 0
    ? { source: "input", from: 0, part: target.part! }
    : undefined;
}

function feedKey(target: Target): FeedKey | null {
  if (!Number.isSafeInteger(target.turn) || target.turn < 1) return null;
  if (target.source === undefined) return target.from === undefined && target.part === undefined ? target.turn : null;
  const input = inputOf(target);
  return input ? target.turn + ":input-0-" + input.part : null;
}

export interface Played {
  readonly chars: number;
  readonly next: number;
  readonly epoch: number;
}

let epochs = 0;

function heardAlready(c: SpeechChunk, was: Played | undefined, epoch: number): boolean {
  if (!was) return false;
  if (c.chars !== undefined && c.chars < was.chars) return true;
  if (was.epoch === 0 && c.chars !== undefined && c.chars === was.chars) return true;
  return epoch === was.epoch && (c.chars === undefined || c.chars === was.chars) && c.offset < was.next;
}

class Feed {
  readonly epoch = ++epochs;
  player: VocePlayer | null = null;
  cancelled = false;
  ended = false;
  unheard = false;
  chain: Promise<void>;
  open!: () => void;

  constructor(readonly turn: number, readonly input?: InputSpeech) {
    const gate = new Promise<void>((resolve) => {
      this.open = resolve;
    });
    this.chain = gate;
  }

  get key(): FeedKey {
    return feedKey({ turn: this.turn, ...this.input })!;
  }

  then(fn: () => void | Promise<void>): void {
    this.chain = this.chain.then(() => (this.cancelled ? undefined : fn())).catch(() => undefined);
  }
}

export class VoiceHub {
  private readonly feeds = new Map<FeedKey, Feed>();
  private readonly conn: SpeechSession;
  private readonly said = new Set<FeedKey>();
  private readonly partial = new Set<FeedKey>();
  private spoken: FeedKey | null = null;
  private closed = false;
  private voiceOn = false;
  private inputSupported = false;

  constructor(
    private readonly deps: HubDeps,
    private readonly aria: string,
    private readonly store: string,
    transport: SpeechTransport,
  ) {
    this.conn = transport.open(
      { aria },
      {
        ready: (e) => {
          this.inputSupported = e.input === true;
          this.deps.inputReady?.(this.inputSupported);
        },
        disconnected: () => {
          this.inputSupported = false;
          this.deps.inputReady?.(false);
          for (const feed of this.feeds.values()) {
            if (feed.input) this.discard(feed);
            else if (feed.player?.speaking()) this.failTurn(feed.key);
          }
        },
        start: (e) => this.start(e),
        chunk: (c) => this.chunk(c),
        end: (e) => {
          const key = feedKey(e);
          if (key === null) return;
          if (e.partial) this.partial.add(key);
          this.finish(key, (f) => {
            f.player?.end(e.key || "");
            if (f.unheard) f.player?.play();
          });
        },
        stored: (e) => {
          const key = feedKey(e);
          if (key !== null && !this.feeds.get(key)?.player) this.play(e.turn, inputOf(e));
        },
        cancel: (e) => {
          const key = feedKey(e);
          if (key !== null) this.cancelTurn(key);
        },
        error: (e) => {
          if (e.turn === undefined) return;
          const key = feedKey({ ...e, turn: e.turn });
          if (key === null) return;
          const asked = this.said.delete(key);
          this.failTurn(key);
          if (asked || e.code !== "speech") this.deps.note(faultWords(e.code));
        },
      },
    );
  }

  voice(on: boolean): void {
    this.voiceOn = on;
    this.conn.voice(on);
    if (on) return;
    for (const feed of this.feeds.values()) {
      this.hush(feed);
      this.halt(feed.player);
    }
  }

  cancel(): void {
    this.conn.cancel();
  }

  stopAll(): void {
    this.conn.cancel();
    for (const feed of this.feeds.values()) {
      if (feed.input) {
        this.discard(feed);
        continue;
      }
      this.hush(feed);
      this.halt(feed.player);
    }
  }

  private halt(player: VocePlayer | null): void {
    if (!player) return;
    if (player.speaking() || player.state() === "draining") player.stop();
    else player.pause();
  }

  close(): void {
    this.closed = true;
    this.inputSupported = false;
    this.deps.inputReady?.(false);
    this.conn.close();
    for (const feed of this.feeds.values()) this.discard(feed);
    this.feeds.clear();
    this.deps.speaking(null);
  }

  prepareInput(): void {
    if (!this.closed) this.conn.prepareInput?.();
  }

  replay(turn: number, input?: InputSpeech): void {
    if (input && !this.inputSupported) {
      this.deps.note("This server cannot read your message aloud yet.");
      return;
    }
    const key = feedKey({ turn, ...input });
    if (key === null || this.closed) return;
    this.said.delete(key);
    const heard = this.feeds.get(key)?.player;
    if (this.partial.has(key) && !(heard && ACTIVE.has(heard.state()))) {
      this.partial.delete(key);
      this.said.add(key);
      this.conn.say(turn, input);
      return;
    }
    this.play(turn, input);
  }

  private play(turn: number, input?: InputSpeech): void {
    const key = feedKey({ turn, ...input });
    if (key === null) return;
    const feed = this.feeds.get(key);
    let player = feed?.player ?? null;
    if (player && ACTIVE.has(player.state())) return;
    if (!player) {
      const slot = input ? this.deps.inputSlot?.(turn, input.part) : this.deps.firstSlot(turn);
      if (!slot) {
        this.deps.note(faultWords("silent"));
        return;
      }
      const made = feed ?? new Feed(turn, input);
      made.open();
      player = this.mount(made, slot, this.key(made));
      this.feeds.set(key, made);
    }
    player.play();
  }

  private expired(feed: Feed): void {
    if (this.closed || this.feeds.get(feed.key) !== feed) return;
    const dead = feed.player;
    feed.player = null;
    this.feeds.delete(feed.key);
    dead?.destroy();
    if (this.said.has(feed.key)) {
      this.said.delete(feed.key);
      this.deps.note(feed.input ? "No audio for this message." : "No audio for this turn.");
      return;
    }
    this.said.add(feed.key);
    this.conn.say(feed.turn, feed.input);
  }

  private key(feed: Feed): string {
    const part = feed.input ? "/input-0-" + feed.input.part : "";
    return this.store + "/" + this.aria + ":" + feed.turn + part + "/out";
  }

  private active(feed: Feed): string {
    return this.aria + ":" + feed.key;
  }

  private mount(feed: Feed, slot: HTMLElement, audioId = ""): VocePlayer {
    const player = this.deps.voce.create(this.deps.doc, {
      audioId,
      src: this.deps.audioSrc,
      status: this.deps.audioStatus,
      label: feed.input ? "Spoken message" : "Spoken reply",
      change: (state) => {
        settleSpeakFor(state);
        this.deps.session.clip(this.active(feed), ACTIVE.has(state));
        if (state === "expired") this.expired(feed);
      },
    });
    player.el.setAttribute("data-for", String(feed.turn));
    if (feed.input) player.el.setAttribute("data-input-part", String(feed.input.part));
    slot.appendChild(player.el);
    feed.player = player;
    return player;
  }

  private async playerFor(feed: Feed, node: number): Promise<VocePlayer | null> {
    if (feed.player) return feed.player;
    for (let waited = 0; waited <= SLOT_WAIT_MS; waited += SLOT_POLL_MS) {
      if (feed.cancelled || this.closed) return null;
      const slot = feed.input ? this.deps.inputSlot?.(feed.turn, feed.input.part) : this.deps.slot(feed.turn, node);
      if (slot) return this.mount(feed, slot);
      await this.deps.wait(SLOT_POLL_MS);
    }
    return null;
  }

  private start(e: SpeechStart): void {
    const key = feedKey(e);
    if (key === null) return;
    const prefix = this.aria + ":" + key + ":";
    if (e.say) for (const k of [...this.deps.played.keys()]) if (k.startsWith(prefix)) this.deps.played.delete(k);
    if (e.partial) this.partial.add(key);
    if (!e.say && (!this.voiceOn || this.deps.hidden?.())) return;
    const old = this.feeds.get(key);
    if (old && !old.ended && !old.cancelled) return;
    old?.player?.destroy();
    const feed = new Feed(e.turn, inputOf(e));
    this.feeds.set(key, feed);
    feed.open();
    feed.then(async () => {
      const player = await this.playerFor(feed, e.node);
      if (!player || feed.cancelled) return;
      if (!player.start({ format: e.format, rate: e.rate, bits: e.bits, channels: e.channels }) && e.say) feed.unheard = true;
    });
  }

  private chunk(c: SpeechChunk): void {
    const id = feedKey(c);
    if (id === null) return;
    const feed = this.feeds.get(id);
    if (!feed) return;
    const key = this.aria + ":" + id + ":" + c.node;
    feed.then(() => {
      if (!feed.player) return;
      if (heardAlready(c, this.deps.played.get(key), feed.epoch)) return;
      this.deps.played.set(key, { chars: c.chars ?? this.deps.played.get(key)?.chars ?? 0, next: c.offset + c.pcm.byteLength, epoch: feed.epoch });
      this.spoken = id;
      this.deps.speaking(feed.input ? null : { turn: c.turn, node: c.node, chars: c.chars });
      feed.player.push(c.pcm);
    });
  }

  private finish(key: FeedKey, fn: (f: Feed) => void): void {
    const feed = this.feeds.get(key);
    if (!feed) return;
    feed.ended = true;
    feed.then(() => {
      this.quiet(key);
      fn(feed);
    });
  }

  private discard(feed: Feed): void {
    this.hush(feed);
    this.feeds.delete(feed.key);
    this.said.delete(feed.key);
    this.partial.delete(feed.key);
    if (feed.input) {
      const prefix = this.aria + ":" + feed.key + ":";
      for (const key of this.deps.played.keys()) if (key.startsWith(prefix)) this.deps.played.delete(key);
    }
    this.deps.session.clip(this.active(feed), false);
    const player = feed.player;
    feed.player = null;
    player?.destroy();
  }

  private hush(feed: Feed): void {
    feed.ended = true;
    feed.cancelled = true;
    feed.open();
    this.quiet(feed.key);
  }

  private silence(feed: Feed): void {
    this.hush(feed);
    if (feed.player) {
      feed.player.stop();
      feed.player.end("");
    }
  }

  private cancelTurn(key: FeedKey): void {
    const feed = this.feeds.get(key);
    if (feed?.input) this.discard(feed);
    else if (feed) this.silence(feed);
  }

  private failTurn(key: FeedKey): void {
    const feed = this.feeds.get(key);
    if (!feed) return;
    if (feed.input) this.discard(feed);
    else {
      this.hush(feed);
      feed.player?.fail();
    }
  }

  private quiet(key: FeedKey): void {
    if (this.spoken !== key) return;
    this.spoken = null;
    this.deps.speaking(null);
  }
}
