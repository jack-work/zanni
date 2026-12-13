import { act, cleanup, createEvent, fireEvent, render } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { useRef } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import fixture from "./fixtures/msg-tap.json";
import { MessageTap, LONG_MS, SLOP_PX, type SourceOf } from "zanni-react/jotai/components/message-tap";
import { handsFreeAtom, inputSpeechReadyAtom, replayAtom, voiceControlAtom } from "zanni-react/jotai";

type Row = (typeof fixture.rows)[number] & { handsFree?: boolean; noSource?: boolean; press?: string; asks?: number[]; copied?: string; ack?: string; focus?: string; clipboard?: string; executed?: number; selects?: unknown[]; inputReady?: boolean; direct?: boolean };

const source = fixture.source as Record<string, string>;
const sourceOf: SourceOf = (turn, el) => source[turn + ":" + (el.matches(".nodi-said") ? "said:" + el.dataset.part : "prose:" + el.dataset.node)] ?? null;

function Harness({ known }: { known: boolean }) {
  const host = useRef<HTMLElement | null>(null);
  const list = useRef<HTMLOListElement | null>(null);
  return (
    <main className="fw-main" ref={host}>
      <ol className="nodi-turns" ref={list}>
        <li className="nodi-turn" data-turn="7" data-state="done">
          <div className="nodi-turn-head">
            <h2 className="nodi-turn-no">Turn 7</h2>
            <button type="button">Fork here</button>
          </div>
          <div className="nodi-turn-body">
            <div className="nodi-input">
              <div className="nodi-said" data-from="you" data-part="0" data-input-from="0" tabIndex={0}>
                <div className="nodi-by">
                  <span className="nodi-who">You</span>
                  <span className="nodi-when">09:12</span>
                </div>
                <div className="nodi-said-text">Please check the dark theme.</div>
              </div>
              <div className="nodi-said" data-part="1" data-input-from="0" tabIndex={0}>
                <div className="nodi-said-text">Second input segment.</div>
              </div>
            </div>
            <div className="nodi-prose" data-node="3" data-settled="" tabIndex={0}>
              <div className="nodi-text">
                <p>
                  Line one with <a href="#/c0ffee01/deadbeef">a link</a> and <code className="inline-code">a call</code>.
                </p>
                <pre>
                  <code>const x = 1;</code>
                </pre>
              </div>
              <div className="nodi-voice" data-voice-slot="7:3"><span className="voice-content">Player</span></div>
              <button type="button" className="embedded-button"><span>Control</span></button>
              <input className="embedded-input" />
              <textarea className="embedded-textarea" />
              <select className="embedded-select"><option>Control</option></select>
              <details><summary>Details</summary></details>
              <label className="embedded-label">Label</label>
              <span role="button" className="embedded-role">Control</span>
              <span contentEditable suppressContentEditableWarning className="embedded-edit">Edit</span>
            </div>
            <div className="nodi-prose" data-node="4" data-settled="" tabIndex={0}>
              <div className="nodi-text">
                <ol>
                  <li>read backward</li>
                  <li>follow live</li>
                </ol>
              </div>
            </div>
          </div>
        </li>
        <li className="nodi-turn" data-turn="8" data-state="open">
          <div className="nodi-turn-body">
            <div className="nodi-prose" data-node="2" data-settled="" tabIndex={0}>
              <div className="nodi-text">
                <p>Working on it.</p>
              </div>
            </div>
            <div className="nodi-prose" data-node="5">
              <div className="nodi-text">
                <p>Still arriving</p>
              </div>
            </div>
          </div>
        </li>
      </ol>
      <MessageTap listRef={list} hostRef={host} sourceOf={known ? sourceOf : undefined} />
      <p className="outside-mark">around</p>
    </main>
  );
}

let clock = 1000;
function at<T extends Event>(ev: T, ms: number): T {
  Object.defineProperty(ev, "timeStamp", { value: ms });
  return ev;
}
function press(el: Element) {
  fireEvent(el, at(createEvent.pointerDown(el, { clientX: 10, clientY: 10, isPrimary: true, button: 0, pointerId: 1 }), clock));
}
function click(el: Element, y = 10, detail = 1) {
  fireEvent(el, at(createEvent.click(el, { clientX: 10, clientY: y, button: 0, detail }), clock));
}
function key(el: HTMLElement, k: string) {
  el.focus();
  fireEvent.keyDown(el, { key: k });
}

function play(el: HTMLElement, gesture: string) {
  clock += 1000;
  const tap = (t: Element, held = 80, y = 10) => {
    press(t);
    clock += held;
    click(t, y);
  };
  if (gesture === "tap") tap(el);
  else if (gesture === "tap-reply") tap(document.querySelector("[data-node='4']")!);
  else if (gesture === "roll") tap(el, 80, 10 + SLOP_PX - 2);
  else if (gesture === "quick") tap(el, LONG_MS - 40);
  else if (gesture === "drag") tap(el, 120, 10 + SLOP_PX + 6);
  else if (gesture === "long") tap(el, LONG_MS + 50);
  else if (gesture === "select") {
    const range = document.createRange();
    range.selectNodeContents(el);
    window.getSelection()?.addRange(range);
    tap(el);
  } else if (gesture === "double") {
    press(el);
    clock += 80;
    click(el, 10, 2);
  } else if (gesture === "outside") {
    const out = document.querySelector(".outside-mark")!;
    fireEvent(out, at(createEvent.pointerDown(out, { clientX: 1, clientY: 1, isPrimary: true, button: 0 }), clock));
    click(out, 1);
  } else if (gesture === "escape") fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" });
  else if (gesture === "enter") key(el, "Enter");
  else if (gesture === "space") key(el, " ");
}

function shown(): string[] {
  return [...document.querySelectorAll<HTMLElement>(".fw-msg-acts .fw-msg-act")].map((b) => b.dataset.action ?? "");
}

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "innerText", {
    configurable: true,
    get(this: HTMLElement) {
      return this.children.length ? [...this.children].map((c) => (c as HTMLElement).innerText).join("\n") : (this.textContent ?? "");
    },
  });
});
afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
  vi.restoreAllMocks();
});

describe("a message's tap actions", () => {
  for (const row of fixture.rows as Row[]) {
    it(row.name, async () => {
      const store = createStore();
      const replay = vi.fn();
      store.set(voiceControlAtom, { replay } as never);
      store.set(inputSpeechReadyAtom, row.inputReady !== false);
      if (row.handsFree) store.set(handsFreeAtom, { ...store.get(handsFreeAtom), state: "listening" });
      const writes: string[] = [];
      const writeText = (t: string) => {
        if (row.clipboard === "reject") return Promise.reject(new Error("denied"));
        writes.push(t);
        return Promise.resolve();
      };
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: row.clipboard === "absent" ? undefined : { writeText } });
      const execute = vi.fn(() => {
        if (row.clipboard === "throw") throw new Error("denied");
        if (row.clipboard === "fail") return false;
        writes.push(document.querySelector<HTMLTextAreaElement>("body > textarea")?.value ?? "");
        return true;
      });
      if (row.clipboard === "fail" || row.clipboard === "throw") Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
      Object.defineProperty(document, "execCommand", { configurable: true, value: execute });
      render(
        <Provider store={store}>
          <Harness known={!row.noSource} />
        </Provider>,
      );
      const el = document.querySelector<HTMLElement>(row.on)!;
      expect(el, row.on).toBeTruthy();
      for (const g of row.gestures) act(() => play(el, g));
      if (row.direct) act(() => store.set(replayAtom, 7, { source: "input", from: 0, part: 0 }));
      if (row.press) {
        const b = document.querySelector<HTMLButtonElement>(".fw-msg-act[data-action='" + row.press + "']")!;
        expect(b, row.press).toBeTruthy();
        await act(async () => {
          fireEvent.pointerDown(b, { isPrimary: true, button: 0 });
          fireEvent.click(b);
        });
      }
      expect(shown()).toEqual(row.shows);
      if (row.asks) expect(replay.mock.calls.map((c) => c[0])).toEqual(row.asks);
      if (row.selects) expect(replay.mock.calls.map((c) => c[1] ?? null)).toEqual(row.selects);
      if (row.copied !== undefined) expect(writes).toEqual([row.copied]);
      if (row.executed !== undefined) expect(execute).toHaveBeenCalledTimes(row.executed);
      expect(document.querySelector("body > textarea")).toBeNull();
      if (row.ack) expect(document.querySelector(".fw-msg-said")?.textContent).toBe(row.ack);
      if (row.focus === "message") expect(document.activeElement).toBe(el.closest(".nodi-prose, .nodi-said"));
      else if (row.focus) expect((document.activeElement as HTMLElement | null)?.dataset.action).toBe(row.focus);
    });
  }
});
