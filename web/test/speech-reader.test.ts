import { describe, expect, it } from "vitest";
import fixture from "./fixtures/speech-reader.json";
import type { SocketLike } from "../src/speech/live-words";
import { Reader } from "../src/speech/reader";

interface Want {
  readonly state?: string;
  readonly part?: number;
  readonly note?: string;
  readonly voice?: string;
  readonly asked?: readonly number[];
  readonly open?: readonly number[];
  readonly heard?: string;
  readonly rests?: number;
}

class Voice implements SocketLike {
  binaryType = "blob";
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  part = -1;
  ended = false;
  send(data: string | ArrayBuffer) {
    const frame = JSON.parse(data as string) as { text?: string; end?: boolean };
    if (frame.text) this.part = fixture.parts.indexOf(frame.text);
    this.ended ||= !!frame.end;
  }
  close() {
    this.readyState = 3;
  }
}

function bench() {
  const sockets: Voice[] = [];
  let heard = "";
  let sounding = false;
  let rests = 0;
  let unlocked = true;
  let silent = false;
  let stored = { ended() {}, failed() {} };
  let drained = () => {};
  const reader: Reader = new Reader({
    open: () => {
      const socket = new Voice();
      sockets.push(socket);
      return socket;
    },
    live: (done) => {
      drained = done;
      const name = `live ${reader.snapshot().part}`;
      return {
        start: () => {
          if (unlocked) heard = name;
          return unlocked;
        },
        push: () => {},
        end: () => {
          if (silent) done();
        },
        stop: () => void (heard = heard === name ? "" : heard),
        seconds: () => 7,
      };
    },
    stored: (on) => {
      stored = on;
      const at = { id: "", from: 0 };
      return {
        play: (id, from, speed) => {
          Object.assign(at, { id, from });
          heard = `stored ${id} @ ${from} x ${speed}`;
        },
        speed: (speed) => void (heard = `stored ${at.id} @ ${at.from} x ${speed}`),
        stop: () => {
          heard = heard.startsWith("stored") ? "" : heard;
          return 3;
        },
      };
    },
    sounding: (on) => {
      sounding = on;
      if (!on) rests++;
    },
  });
  reader.load(fixture.parts);
  const making = (part: string) => sockets.findLast((s) => s.part === Number(part) && s.readyState === 1)!;
  const steps: Record<string, (arg: string) => void> = {
    play: (part) => reader.play(part ? Number(part) : undefined),
    stop: () => reader.stop(),
    speed: (speed) => reader.setSpeed(Number(speed)),
    voice: (voice) => reader.setVoice(voice),
    sound: (part) => making(part).onmessage!({ data: new ArrayBuffer(4800) }),
    stored: (part) => making(part).onmessage!({ data: JSON.stringify({ audio_id: part }) }),
    refused: (part) => making(part).onmessage!({ data: JSON.stringify({ error: "day-limit", limit: 300000, used: 300000 }) }),
    drop: (part) => making(part).onclose!(),
    drained: () => drained(),
    silent: () => void (silent = true),
    ended: () => stored.ended(),
    failed: () => stored.failed(),
    locked: () => void (unlocked = false),
  };
  const take = (step: string) => {
    const [name, arg = ""] = step.split(" ");
    const before = sockets.length;
    steps[name!]!(arg);
    for (const socket of sockets.slice(before)) socket.onopen?.();
  };
  return { reader, take, sockets, heard: () => heard, sounding: () => sounding, rests: () => rests };
}

describe("reading a text aloud (fixtures/speech-reader.json)", () => {
  for (const row of fixture.rows as { name: string; steps: string[]; want: Want }[]) {
    it(row.name, () => {
      const b = bench();
      row.steps.forEach(b.take);
      const { asked, open, heard, rests, ...page } = row.want;
      expect(b.reader.snapshot()).toMatchObject(page);
      if (asked) expect(b.sockets.map((s) => s.part)).toEqual(asked);
      if (open) expect(b.sockets.filter((s) => s.readyState === 1).map((s) => s.part)).toEqual(open);
      if (heard !== undefined) expect(b.heard()).toBe(heard);
      if (rests !== undefined) expect(b.rests()).toBe(rests);
      expect(b.sockets.every((s) => s.ended)).toBe(true);
      expect(b.sounding()).toBe(b.reader.snapshot().state !== "idle");
    });
  }
});
