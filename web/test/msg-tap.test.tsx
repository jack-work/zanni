import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "./fixtures/msg-tap.json";
import { MessageTap, LONG_MS, SLOP_PX } from "zanni-react/jotai/components/message-tap";
import { voiceControlAtom } from "zanni-react/jotai";

function Harness() {
  const host = useRef<HTMLElement | null>(null);
  const list = useRef<HTMLOListElement | null>(null);
  return (
    <main className="fw-main" ref={host}>
      <ol className="nodi-turns" ref={list}>
        <li className="nodi-turn" data-turn="7">
          <div className="nodi-turn-head">
            <h2 className="nodi-turn-no">Turn 7</h2>
            <button type="button">Fork here</button>
          </div>
          <div className="nodi-turn-body">
            <div className="nodi-input">
              <div className="nodi-said" data-from="you">
                <div className="nodi-by">
                  <span className="nodi-who">You</span>
                  <span className="nodi-when">09:12</span>
                </div>
                <div className="nodi-said-text">Please check the dark theme.</div>
              </div>
            </div>
            <div className="nodi-prose" data-settled="">
              <div className="nodi-text">
                <p>
                  Line one with <a href="#/c0ffee01/deadbeef">a link</a>.
                </p>
                <p>Line two.</p>
              </div>
              <div className="nodi-voice" data-voice-slot="7:3" />
            </div>
            <div className="nodi-prose" data-open-stream="">
              <div className="nodi-text">
                <p>Still arriving</p>
              </div>
            </div>
          </div>
        </li>
      </ol>
      <MessageTap listRef={list} hostRef={host} />
      <p className="outside-mark">around</p>
    </main>
  );
}

let clock = 1000;
function at<T extends Event>(ev: T, ms: number): T {
  Object.defineProperty(ev, "timeStamp", { value: ms });
  return ev;
}
function press(el: Element, x: number, y: number) {
  fireEvent(el, at(createEvent.pointerDown(el, { clientX: x, clientY: y, isPrimary: true, button: 0, pointerId: 1 }), clock));
}
function click(el: Element, x: number, y: number, detail = 1) {
  fireEvent(el, at(createEvent.click(el, { clientX: x, clientY: y, button: 0, detail }), clock));
}

function play(el: Element, gesture: string) {
  clock += 1000;
  if (gesture === "tap") {
    press(el, 10, 10);
    clock += 80;
    click(el, 10, 10);
  } else if (gesture === "drag") {
    press(el, 10, 10);
    clock += 120;
    click(el, 10, 10 + SLOP_PX + 6);
  } else if (gesture === "long") {
    press(el, 10, 10);
    clock += LONG_MS + 50;
    click(el, 10, 10);
  } else if (gesture === "select") {
    const range = document.createRange();
    range.selectNodeContents(el);
    window.getSelection()?.addRange(range);
    press(el, 10, 10);
    clock += 80;
    click(el, 10, 10);
  } else if (gesture === "double") {
    press(el, 10, 10);
    clock += 80;
    click(el, 10, 10, 2);
  } else if (gesture === "outside") {
    const out = document.querySelector(".outside-mark")!;
    fireEvent(out, at(createEvent.pointerDown(out, { clientX: 1, clientY: 1, isPrimary: true, button: 0 }), clock));
    click(out, 1, 1);
  } else if (gesture === "escape") {
    fireEvent.keyDown(document, { key: "Escape" });
  }
}

function shown(): string[] {
  return [...document.querySelectorAll<HTMLElement>(".fw-msg-acts .fw-msg-act")].map((b) => b.dataset.action ?? "");
}

beforeEach(() => {
  window.getSelection()?.removeAllRanges();
});
afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
  vi.restoreAllMocks();
});

describe("a message's tap actions", () => {
  for (const row of fixture.rows) {
    it(row.name, () => {
      render(
        <Provider store={createStore()}>
          <Harness />
        </Provider>,
      );
      const el = document.querySelector(row.on)!;
      expect(el, row.on).toBeTruthy();
      for (const g of row.gestures) act(() => play(el, g));
      expect(shown()).toEqual(row.shows);
    });
  }

  for (const row of fixture.copy) {
    it(row.name, async () => {
      const writes: string[] = [];
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => (writes.push(t), Promise.resolve()) } });
      render(
        <Provider store={createStore()}>
          <Harness />
        </Provider>,
      );
      const el = document.querySelector<HTMLElement>(row.on)!;
      for (const p of el.querySelectorAll("p")) Object.defineProperty(p, "innerText", { configurable: true, get: () => p.textContent });
      const body = el.querySelector<HTMLElement>(".nodi-text, .nodi-said-text")!;
      Object.defineProperty(body, "innerText", { configurable: true, get: () => [...body.children].map((c) => c.textContent).join("\n\n") || body.textContent });
      act(() => play(el, "tap"));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy text" }));
      });
      expect(writes).toEqual([row.text]);
      expect(await screen.findByText("Copied", { selector: ".fw-msg-said" })).toBeTruthy();
    });
  }

  it("read aloud asks the voice for that turn's reply and closes", () => {
    const store = createStore();
    const replay = vi.fn();
    store.set(voiceControlAtom, { replay } as never);
    render(
      <Provider store={store}>
        <Harness />
      </Provider>,
    );
    act(() => play(document.querySelector(".nodi-prose")!, "tap"));
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Read aloud" }));
    });
    expect(replay).toHaveBeenCalledWith(7);
    expect(shown()).toEqual([]);
  });
});
