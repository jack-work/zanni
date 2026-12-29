import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { Composer, KEYBOARD_CLOSE_SETTLE_MS, TURN_SETTLE_MS, onKeyboard, trackViewport } from "zanni-react";

function Harness({ submit = () => {}, running = false, onAttach = () => {}, onCommand = () => {}, commandOn = false, prompt }: { submit?: () => void; onAttach?: () => void; onCommand?: () => void; commandOn?: boolean; running?: boolean; prompt?: string }) {
  const [v, setV] = useState("");
  return <Composer value={v} onChange={setV} prompt={prompt} onSubmit={submit} sendLabel={running ? "Steer" : "Send"} sendGlyph={running ? "↳" : "✎"} attach={{ glyph: "❝", label: "Attach", onClick: onAttach }} command={{ glyph: "∴", label: "Command", pressed: commandOn, onClick: onCommand }} running={running} heightVar="--test-h" />;
}

const box = () => screen.getByLabelText("Message", { selector: "textarea" }) as HTMLTextAreaElement;

describe("Composer", () => {
  it("sends on Enter, breaks on Shift+Enter, and never during IME composition", () => {
    const submit = vi.fn();
    render(<Harness submit={submit} />);
    fireEvent.change(box(), { target: { value: "hi" } });
    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
    expect(submit).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    expect(submit).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("treats the Enter that Safari sends after an IME candidate as part of the composition", () => {
    const submit = vi.fn();
    render(<Harness submit={submit} />);
    fireEvent.keyDown(box(), { key: "Enter", keyCode: 229 });
    expect(submit).not.toHaveBeenCalled();
  });

  it("is a plain textarea with autocapitalize, autocorrect and spellcheck set on purpose", () => {
    render(<Harness />);
    expect(box().getAttribute("autocapitalize")).toBe("sentences");
    expect(box().getAttribute("autocorrect")).toBe("off");
    expect(box().getAttribute("spellcheck")).toBe("false");
    expect(document.querySelector("[contenteditable]")).toBeNull();
  });

  it("keeps focus in the box when a send tap started with the box focused, and does not steal it otherwise", () => {
    render(<Harness />);
    const send = screen.getByRole("button", { name: "Send" });
    box().focus();
    fireEvent.pointerDown(send);
    box().blur();
    fireEvent.click(send);
    expect(document.activeElement).toBe(box());
    box().blur();
    fireEvent.pointerDown(send);
    fireEvent.click(send);
    expect(document.activeElement).not.toBe(box());
  });

  it("refuses the mousedown on the send button, which would take focus from the box", () => {
    render(<Harness />);
    expect(fireEvent.mouseDown(screen.getByRole("button", { name: "Send" }))).toBe(false);
  });

  it("blurs a box the keyboard left behind once the close has settled, and not before", () => {
    vi.useFakeTimers();
    const vv = Object.assign(new EventTarget(), { height: 508, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, "visualViewport", { value: vv, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
    render(<Harness />);
    const stop = trackViewport();
    box().focus();
    vv.height = 844;
    act(() => {
      vv.dispatchEvent(new Event("resize"));
      vi.advanceTimersByTime(KEYBOARD_CLOSE_SETTLE_MS - 10);
    });
    expect(document.activeElement).toBe(box());
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(document.activeElement).not.toBe(box());
    stop();
    vi.useRealTimers();
  });

  describe("King dismissal rows: a persistent invalid reading dismisses the keyboard, never hides the composer", () => {
    const root = () => getComputedStyle(document.documentElement);
    const usable = () => {
      const h = root().getPropertyValue("--zr-vv-h").trim();
      const kb = root().getPropertyValue("--zr-kb").trim();
      return { h, kb, ok: (h === "" || parseFloat(h) > 48) && (kb === "" || parseFloat(kb) < window.innerHeight) };
    };
    const setup = (height: number) => {
      vi.useFakeTimers();
      const vv = Object.assign(new EventTarget(), { height, offsetTop: 0, scale: 1 });
      Object.defineProperty(window, "visualViewport", { value: vv, configurable: true });
      Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
      Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
      const seen: boolean[] = [];
      const off = onKeyboard((open) => seen.push(open));
      render(<Harness />);
      const stop = trackViewport();
      const move = (h: number) => act(() => { vv.height = h; vv.dispatchEvent(new Event("resize")); });
      const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
      const done = () => { stop(); off(); vi.useRealTimers(); };
      return { vv, seen, move, wait, done };
    };
    const typeDraft = () => fireEvent.change(box(), { target: { value: "a draft before the dismissal" } });

    for (const reading of [0, 8]) {
      it(`(i) counted open, then ${reading} px persists: onKeyboard(false), the box blurs, the draft stays, re-focus holds`, () => {
        const t = setup(844);
        box().focus();
        typeDraft();
        t.move(508);
        expect(t.seen).toEqual([true]);
        t.move(reading);
        t.wait(TURN_SETTLE_MS + KEYBOARD_CLOSE_SETTLE_MS + 100);
        const after = { active: document.activeElement === box(), seen: [...t.seen], draft: box().value, ...usable() };
        box().focus();
        t.wait(TURN_SETTLE_MS + KEYBOARD_CLOSE_SETTLE_MS + 100);
        const refocused = document.activeElement === box();
        console.log(`(i) ${reading}px: input focused after ${after.active}, seen ${JSON.stringify(after.seen)}, draft ${after.draft === "a draft before the dismissal" ? "kept" : "LOST"}, --zr-vv-h ${after.h || "-"} --zr-kb ${after.kb || "-"}, refocus holds ${refocused}`);
        t.done();
        expect(after.active).toBe(false);
        expect(after.seen).toEqual([true, false]);
        expect(after.draft).toBe("a draft before the dismissal");
        expect(after.ok).toBe(true);
        expect(refocused).toBe(true);
      });

      it(`(ii) ${reading} px from the first focus, never counted open: the keyboard is still dismissed`, () => {
        const t = setup(reading);
        box().focus();
        typeDraft();
        t.wait(TURN_SETTLE_MS + KEYBOARD_CLOSE_SETTLE_MS + 100);
        const after = { active: document.activeElement === box(), seen: [...t.seen], draft: box().value, ...usable() };
        console.log(`(ii) ${reading}px: input focused after ${after.active}, seen ${JSON.stringify(after.seen)}, draft ${after.draft === "a draft before the dismissal" ? "kept" : "LOST"}, --zr-vv-h ${after.h || "-"} --zr-kb ${after.kb || "-"}`);
        t.done();
        expect(after.draft).toBe("a draft before the dismissal");
        expect(after.ok).toBe(true);
        expect(after.active).toBe(false);
      });
    }

    it("(i) counted open, then a turn whose reading is 0 px and stays: dismissed once the re-read window ends, not before", () => {
      const t = setup(844);
      box().focus();
      typeDraft();
      t.move(508);
      Object.defineProperty(window, "innerWidth", { value: 844, configurable: true });
      Object.defineProperty(window, "innerHeight", { value: 390, configurable: true });
      t.move(0);
      t.wait(TURN_SETTLE_MS / 2);
      const during = { active: document.activeElement === box(), seen: [...t.seen] };
      t.wait(TURN_SETTLE_MS + KEYBOARD_CLOSE_SETTLE_MS);
      const after = { active: document.activeElement === box(), seen: [...t.seen], draft: box().value, ...usable() };
      console.log(`(i) turn 0px: during focused ${during.active} seen ${JSON.stringify(during.seen)}; after focused ${after.active} seen ${JSON.stringify(after.seen)} draft ${after.draft === "a draft before the dismissal" ? "kept" : "LOST"} --zr-vv-h ${after.h || "-"} --zr-kb ${after.kb || "-"}`);
      t.done();
      expect(during).toEqual({ active: true, seen: [true] });
      expect(after.active).toBe(false);
      expect(after.seen).toEqual([true, false]);
      expect(after.draft).toBe("a draft before the dismissal");
      expect(after.ok).toBe(true);
    });

    it("(i) a focus moved to a button before the dismissal settles is not stolen", () => {
      const t = setup(844);
      const button = document.createElement("button");
      document.body.appendChild(button);
      box().focus();
      t.move(508);
      t.move(0);
      act(() => button.focus());
      t.wait(TURN_SETTLE_MS + KEYBOARD_CLOSE_SETTLE_MS + 100);
      const kept = document.activeElement === button;
      t.done();
      button.remove();
      expect(kept).toBe(true);
    });

    it("no blur while a turn's readings are valid and settle to a keyboard", () => {
      const t = setup(844);
      box().focus();
      t.move(508);
      Object.defineProperty(window, "innerWidth", { value: 844, configurable: true });
      Object.defineProperty(window, "innerHeight", { value: 390, configurable: true });
      t.move(508);
      t.wait(200);
      t.move(191);
      t.wait(TURN_SETTLE_MS + KEYBOARD_CLOSE_SETTLE_MS + 100);
      const after = { active: document.activeElement === box(), seen: [...t.seen] };
      t.done();
      expect(after.seen).toEqual([true]);
      expect(after.active).toBe(true);
    });
  });

  describe("King episode rows: one dismissal per invalid episode, no stale timer, recovery cancels", () => {
    const S = KEYBOARD_CLOSE_SETTLE_MS;
    const setup = (height: number) => {
      vi.useFakeTimers();
      const vv = Object.assign(new EventTarget(), { height, offsetTop: 0, scale: 1 });
      Object.defineProperty(window, "visualViewport", { value: vv, configurable: true });
      Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
      Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
      render(<Harness />);
      const blurs: number[] = [];
      const start = Date.now();
      box().addEventListener("blur", () => blurs.push(Date.now() - start));
      const stop = trackViewport();
      const move = (h: number) => act(() => { vv.height = h; vv.dispatchEvent(new Event("resize")); });
      const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
      const at = () => Date.now() - start;
      const focused = () => document.activeElement === box();
      const refocus = () => act(() => { box().focus(); });
      const done = () => { stop(); vi.useRealTimers(); };
      return { move, wait, at, focused, refocus, blurs, done };
    };
    const report = (name: string, t: { blurs: number[] }, extra = "") => console.log(`EPISODE ${name}: blurs at ${JSON.stringify(t.blurs)} ${extra}`);

    it("(1) one dismissal per continuous invalid episode: a re-focus in the same episode is not dismissed again", () => {
      const t = setup(0);
      t.refocus();
      t.wait(S + 100);
      const first = [...t.blurs];
      t.refocus();
      t.wait(10 * S);
      const held = t.focused();
      report("(1) same episode", t, `held after re-focus ${held}`);
      t.done();
      expect(first.length).toBe(1);
      expect(t.blurs.length).toBe(1);
      expect(held).toBe(true);
    });

    it("(1) a valid geometry re-arms: the next invalid episode dismisses once more", () => {
      const t = setup(0);
      t.refocus();
      t.wait(S + 100);
      t.refocus();
      t.move(508);
      t.wait(S + 100);
      const afterValid = t.blurs.length;
      t.move(0);
      t.wait(S + 100);
      report("(1) re-armed", t);
      t.done();
      expect(afterValid).toBe(1);
      expect(t.blurs.length).toBe(2);
    });

    it("(2) a pending dismissal is cancelled when the geometry recovers", () => {
      const t = setup(844);
      t.refocus();
      t.move(508);
      t.move(0);
      t.wait(S / 2);
      t.move(508);
      t.wait(4 * S);
      report("(2) recovery", t);
      t.done();
      expect(t.blurs).toEqual([]);
    });

    it("(2) a pending dismissal is cancelled by a new focus", () => {
      const t = setup(0);
      t.refocus();
      t.wait(S / 2);
      act(() => { box().blur(); box().focus(); });
      const blursBefore = t.blurs.length;
      t.wait(S / 2 + 20);
      const heldPastOldTimer = t.focused();
      report("(2) new focus", t, `held past the old timer ${heldPastOldTimer}`);
      t.done();
      expect(heldPastOldTimer).toBe(true);
      expect(t.blurs.length).toBe(blursBefore);
    });

    it("(2) a pending dismissal after a counted keyboard is cancelled by a new focus", () => {
      const t = setup(844);
      t.refocus();
      t.move(508);
      t.move(0);
      t.wait(S / 2);
      act(() => { box().blur(); box().focus(); });
      const mine = t.blurs.length;
      t.wait(S / 2 + 20);
      const held = t.focused();
      report("(2) new focus after counted", t, `held past the old timer ${held}`);
      t.done();
      expect(mine).toBe(1);
      expect(held).toBe(true);
      expect(t.blurs.length).toBe(1);
    });

    for (const [name, validAt, dismissed] of [["just before", S - 10, false], ["just after", S + 10, true]] as const) {
      it(`(4) a valid reading ${name} the timer: ${dismissed ? "dismissed once, then normal" : "never dismissed"}`, () => {
        const t = setup(844);
        t.refocus();
        t.move(508);
        t.move(0);
        t.wait(validAt);
        t.move(508);
        t.wait(4 * S);
        const after = t.blurs.length;
        if (dismissed) {
          t.refocus();
          t.wait(4 * S);
        }
        report(`(4) valid ${name}`, t, `focused at end ${t.focused()}`);
        const end = t.focused();
        t.done();
        expect(after).toBe(dismissed ? 1 : 0);
        expect(t.blurs.length).toBe(dismissed ? 1 : 0);
        expect(end).toBe(true);
      });
    }

    it("(4) an old episode's timer never fires in the next episode", () => {
      const t = setup(844);
      t.refocus();
      t.move(508);
      t.move(0);
      t.wait(S / 2);
      t.move(508);
      t.wait(S / 4);
      const secondStart = t.at();
      t.move(0);
      t.wait(S - 20);
      const beforeSecondTimer = [...t.blurs];
      t.wait(40);
      report("(4) stale timer, next episode", t, `second episode began at ${secondStart}`);
      t.done();
      expect(beforeSecondTimer).toEqual([]);
      expect(t.blurs.length).toBe(1);
    });

    it("(3) after the one dismissal, with the reading still stuck, a tap back in and typing hold for seconds; a valid reading then recovers", () => {
      const t = setup(0);
      t.refocus();
      t.wait(S + 100);
      expect(t.blurs.length).toBe(1);
      t.refocus();
      fireEvent.change(box(), { target: { value: "typed after the dismissal" } });
      t.wait(5000);
      const held = { focused: t.focused(), draft: box().value, blurs: t.blurs.length };
      t.move(508);
      t.wait(2 * S);
      const recovered = t.focused();
      t.move(844);
      t.wait(S + 100);
      const closed = t.focused();
      report("(3) typing over seconds", t, `held ${JSON.stringify(held)} recovered ${recovered} closed-blurred ${!closed}`);
      t.done();
      expect(held).toEqual({ focused: true, draft: "typed after the dismissal", blurs: 1 });
      expect(recovered).toBe(true);
      expect(closed).toBe(false);
      expect(t.blurs.length).toBe(2);
    });

    it("(4) an old episode's timer never fires after a re-focus", () => {
      const t = setup(0);
      t.refocus();
      t.wait(S + 100);
      t.refocus();
      t.move(508);
      t.move(0);
      t.wait(S / 2);
      act(() => { box().blur(); box().focus(); });
      const n = t.blurs.length;
      t.wait(S / 2 + 20);
      const held = t.focused();
      report("(4) stale timer, re-focus", t, `held ${held}`);
      t.done();
      expect(n).toBe(2);
      expect(held).toBe(true);
      expect(t.blurs.length).toBe(2);
    });
  });

  it("submits from the send button, which says Steer while running", () => {
    const submit = vi.fn();
    const { rerender } = render(<Harness submit={submit} />);
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(submit).toHaveBeenCalledTimes(1);
    rerender(<Harness submit={submit} running />);
    expect(screen.getByRole("button", { name: "Steer" })).toBeTruthy();
    expect(document.querySelector("form")!.hasAttribute("data-running")).toBe(true);
  });

  it("writes its height to a CSS variable and draws no strip", () => {
    render(<Harness running />);
    expect(document.querySelector(".zr-strip")).toBeNull();
    expect(document.documentElement.style.getPropertyValue("--test-h")).toMatch(/px$/);
  });
});

describe("the composer row", () => {
  it("draws attach on the left and command and send as one pair on the right, each a glyph pill with a name", () => {
    render(<Harness />);
    const row = document.querySelector(".zr-compose-row")!;
    expect(row.firstElementChild!.getAttribute("aria-label")).toBe("Attach");
    expect(row.firstElementChild!.textContent).toBe("❝");
    const pair = row.querySelector(".zr-pill-pair")!;
    expect([...pair.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Command", "Send"]);
    expect([...pair.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["∴", "✎"]);
    expect(pair.querySelector("button[type=submit]")).toBe(screen.getByRole("button", { name: "Send" }));
  });

  it("the send pill wears the steering glyph while running, and the command pill reports its state", () => {
    const onCommand = vi.fn();
    const { rerender } = render(<Harness running onCommand={onCommand} />);
    expect(screen.getByRole("button", { name: "Steer" }).textContent).toBe("↳");
    fireEvent.click(screen.getByRole("button", { name: "Command" }));
    expect(onCommand).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Command" }).getAttribute("aria-pressed")).toBe("false");
    rerender(<Harness running commandOn />);
    expect(screen.getByRole("button", { name: "Command" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("an attach tap calls back and never submits", () => {
    const submit = vi.fn();
    const onAttach = vi.fn();
    render(<Harness submit={submit} onAttach={onAttach} />);
    fireEvent.click(screen.getByRole("button", { name: "Attach" }));
    expect(onAttach).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
  });
});

describe("the composer row stacks only when the draft outgrows it", () => {
  const row = () => document.querySelector(".zr-compose-row")!;
  const tall = (px: number) => Object.defineProperty(box(), "offsetHeight", { configurable: true, value: px });

  it("starts as one row", () => {
    render(<Harness />);
    expect(row().hasAttribute("data-stack")).toBe(false);
  });

  it("stacks once the box is taller than a line, and stays stacked while there is text", () => {
    render(<Harness />);
    tall(36);
    fireEvent.change(box(), { target: { value: "one line" } });
    expect(row().hasAttribute("data-stack")).toBe(false);
    tall(80);
    fireEvent.change(box(), { target: { value: "one line, then a second one that wraps" } });
    expect(row().hasAttribute("data-stack")).toBe(true);
    tall(36);
    fireEvent.change(box(), { target: { value: "short" } });
    expect(row().hasAttribute("data-stack")).toBe(true);
  });

  it("goes back to one row when the draft is empty", () => {
    render(<Harness />);
    tall(80);
    fireEvent.change(box(), { target: { value: "long enough to wrap" } });
    expect(row().hasAttribute("data-stack")).toBe(true);
    tall(36);
    fireEvent.change(box(), { target: { value: "" } });
    expect(row().hasAttribute("data-stack")).toBe(false);
  });

  it("keeps the same textarea through the change, so focus and the keyboard stay", () => {
    render(<Harness />);
    const node = box();
    node.focus();
    tall(80);
    fireEvent.change(node, { target: { value: "long enough to wrap" } });
    expect(box()).toBe(node);
    expect(document.activeElement).toBe(node);
  });

  it("never stacks a command line", () => {
    render(<Harness prompt=":" />);
    tall(80);
    fireEvent.change(box(), { target: { value: "a long command line that wraps" } });
    expect(row().hasAttribute("data-stack")).toBe(false);
  });

  it("glides the input from where it stood when the row stacks, and snaps under reduced motion", () => {
    window.matchMedia = (() => ({ matches: false })) as unknown as typeof window.matchMedia;
    render(<Harness />);
    const animate = vi.fn();
    (box() as unknown as { animate: typeof animate }).animate = animate;
    const narrow = { left: 60, top: 800, width: 235, height: 36, right: 295, bottom: 836, x: 60, y: 800, toJSON: () => ({}) } as DOMRect;
    const full = { left: 16, top: 748, width: 358, height: 36, right: 374, bottom: 784, x: 16, y: 748, toJSON: () => ({}) } as DOMRect;
    box().getBoundingClientRect = () => (row().hasAttribute("data-stack") ? full : narrow);
    tall(80);
    fireEvent.change(box(), { target: { value: "long enough to wrap" } });
    expect(animate).toHaveBeenCalledTimes(1);
    const frames = (animate.mock.calls[0] as unknown as [Keyframe[]])[0];
    expect(Object.keys(frames[0] as object)).toEqual(["transform"]);
    animate.mockClear();
    window.matchMedia = (() => ({ matches: true })) as unknown as typeof window.matchMedia;
    tall(36);
    fireEvent.change(box(), { target: { value: "" } });
    expect(row().hasAttribute("data-stack")).toBe(false);
    expect(animate).not.toHaveBeenCalled();
  });
});
