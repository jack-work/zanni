import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureTraces, flushTraces } from "../../packages/react/src/jotai/telemetry/trace";
import { trackViewport } from "zanni-react";
import { SAME_MS, SETTLE_MS, watchPhone } from "../src/phone/watch";
import { phoneValues } from "../src/phone/events";

const SCOPE_VALUE = /^[A-Za-z0-9][A-Za-z0-9_.:;=/+-]{0,63}$/;
const SCOPE_DENIES = ["text", "transcript", "content", "message", "prompt", "body", "token", "secret", "pass", "cookie", "auth", "header", "credential", "key", "apikey", "bearer"];

interface Told {
  name: string;
  values: Record<string, string | number | boolean>;
}

let bodies: string[];
let turn: EventTarget;
let ends: (() => void)[];
let view: EventTarget & { width: number; height: number; offsetTop: number; offsetLeft: number; pageTop: number; scale: number };

const valueOf = (v: Record<string, unknown>) => (v.intValue !== undefined ? Number(v.intValue) : (v.stringValue ?? v.boolValue)) as string | number | boolean;

function told(): Told[] {
  flushTraces();
  return bodies
    .flatMap((b) => JSON.parse(b).resourceLogs ?? [])
    .flatMap((r: any) => r.scopeLogs[0].logRecords)
    .map((r: any) => ({
      name: r.body.stringValue,
      values: Object.fromEntries(r.attributes.map((a: any) => [a.key.replace("figchat.phone.", ""), valueOf(a.value)])),
    }));
}

const called = (name: string) => told().filter((t) => t.name === name);
const box = () => document.querySelector<HTMLTextAreaElement>(".zr-input")!;
const press = (el: Element) => el.dispatchEvent(new Event("pointerdown", { bubbles: true }));
const keyboard = (height: number) => {
  view.height = innerHeight - height;
  view.dispatchEvent(new Event("resize"));
};

beforeEach(() => {
  vi.useFakeTimers();
  bodies = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => (bodies.push(init.body as string), new Response("{}"))));
  view = Object.assign(new EventTarget(), { width: innerWidth, height: innerHeight, offsetTop: 0, offsetLeft: 0, pageTop: 0, scale: 1 });
  vi.stubGlobal("visualViewport", view);
  turn = new EventTarget();
  vi.stubGlobal("matchMedia", (media: string) => Object.assign(media.includes("orientation") ? turn : new EventTarget(), { matches: media.includes("portrait") }));
  (document as unknown as { elementsFromPoint: unknown }).elementsFromPoint = () => [];
  document.body.innerHTML =
    '<div class="fw zr-shell" data-route="aria"><div class="fw-status">A title of his</div><div data-zr-scroll>words of his</div>' +
    '<div class="zr-pit-head"><textarea class="zr-input"></textarea><button class="zr-send">Send</button></div><input class="fw-find-input other"></div>';
  configureTraces("otel");
  ends = [trackViewport(), watchPhone()];
});

afterEach(() => {
  ends.forEach((end) => end());
  configureTraces(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("the measures of a phone", () => {
  it("are told once when the page stands still, in numbers and class names that Scope keeps", () => {
    vi.advanceTimersByTime(SETTLE_MS + 2 * SAME_MS);
    vi.advanceTimersByTime(60_000);
    const all = called("phone.measure");
    expect(all).toHaveLength(1);
    const { values } = all[0]!;
    expect(values).toMatchObject({ why: "load", route: "aria", inner_h: innerHeight, view_h: innerHeight, safe_top: 0, kb: false, status_style: "unset", edge: "none" });
    for (const [name, v] of Object.entries(values)) {
      expect(SCOPE_DENIES.filter((w) => name.split(/[._-]/).some((part) => part.startsWith(w)))).toEqual([]);
      if (typeof v === "string") expect(v).toMatch(SCOPE_VALUE);
    }
    expect(bodies.join("")).not.toMatch(/his/);
    expect(document.querySelector(".fw-diag-probes")).toBeNull();
  });

  it("wait while the keyboard stands, and are told once more when it has gone", () => {
    vi.advanceTimersByTime(SETTLE_MS + 2 * SAME_MS);
    press(box());
    box().focus();
    keyboard(300);
    vi.advanceTimersByTime(20_000);
    expect(called("phone.measure")).toHaveLength(1);
    box().blur();
    keyboard(0);
    vi.advanceTimersByTime(20_000);
    expect(called("phone.measure").map((t) => t.values.why)).toEqual(["load", "keyboard_gone"]);
  });

  it("are told again after a turn of the phone", () => {
    vi.advanceTimersByTime(SETTLE_MS + 2 * SAME_MS);
    turn.dispatchEvent(new Event("change"));
    vi.advanceTimersByTime(20_000);
    expect(called("phone.measure").map((t) => t.values.why)).toEqual(["load", "turn"]);
  });

  it.each([
    ["a keyboard that stands", () => (box().focus(), keyboard(300)), () => (box().blur(), keyboard(0))],
    ["a page out of sight", () => vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden"), () => (vi.restoreAllMocks(), document.dispatchEvent(new Event("visibilitychange")))],
  ])("wait for %s without a clock that runs meanwhile", (_what, begin, over) => {
    begin();
    vi.advanceTimersByTime(20_000);
    flushTraces();
    expect(vi.getTimerCount()).toBe(0);
    expect(called("phone.measure")).toEqual([]);
    over();
    vi.advanceTimersByTime(20_000);
    expect(called("phone.measure").map((t) => t.values.why)).toEqual(["load"]);
  });

  it("end with the page", () => {
    window.dispatchEvent(new Event("pagehide"));
    expect(vi.getTimerCount()).toBe(0);
    turn.dispatchEvent(new Event("change"));
    press(box());
    box().focus();
    vi.advanceTimersByTime(20_000);
    expect(told()).toEqual([]);
  });

  it("put a strange sign aside before it is sent", () => {
    expect(phoneValues({ taker: "div.w-[3px] é", nothing: undefined })).toEqual({ "figchat.phone.taker": "div.w-_3px___" });
  });
});

describe("the keyboard", () => {
  it("is told when it stands: how long it took, how high it is, and where the composer is", () => {
    press(box());
    box().focus();
    vi.advanceTimersByTime(300);
    keyboard(200);
    vi.advanceTimersByTime(100);
    keyboard(300);
    vi.advanceTimersByTime(1000);
    const [one, ...more] = called("phone.keyboard");
    expect(more).toEqual([]);
    expect(one!.values).toMatchObject({ stood: true, kb_h: 300, view_h: innerHeight - 300, from_end: 0, from_end_before: 0 });
    expect(one!.values.stands_ms).toBeGreaterThanOrEqual(400);
    expect(one!.values.stands_ms).toBeLessThanOrEqual(600);
    expect(called("phone.keyboard_lost")).toEqual([]);
  });

  it("that never comes is told as such", () => {
    box().focus();
    vi.advanceTimersByTime(4000);
    expect(called("phone.keyboard").map((t) => t.values.stood)).toEqual([false]);
  });

  it("that goes by itself is told with the ms and what took the focus", async () => {
    press(box());
    box().focus();
    vi.advanceTimersByTime(700);
    document.querySelector<HTMLElement>(".fw-find-input")!.focus();
    await Promise.resolve();
    expect(called("phone.keyboard_lost").map((t) => t.values)).toMatchObject([{ ms: 700, taker: "input.fw-find-input.other", opened: false }]);
  });

  it("whose box was taken out of the page is told as removed", () => {
    press(box());
    box().focus();
    vi.advanceTimersByTime(300);
    box().remove();
    vi.advanceTimersByTime(300);
    expect(called("phone.keyboard_lost").map((t) => t.values.taker)).toEqual(["removed"]);
  });

  it.each([
    ["a tap elsewhere", () => press(document.querySelector("[data-zr-scroll]")!)],
    ["Send", () => press(document.querySelector(".zr-send")!)],
    ["Enter", () => box().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))],
    ["more than 1500 ms", () => vi.advanceTimersByTime(1600)],
  ])("that goes after %s is no loss", async (_what, act) => {
    press(box());
    box().focus();
    vi.advanceTimersByTime(300);
    act();
    box().blur();
    await Promise.resolve();
    vi.advanceTimersByTime(3000);
    expect(called("phone.keyboard_lost")).toEqual([]);
  });
});
