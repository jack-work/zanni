import { afterEach, describe, expect, it, vi } from "vitest";
import { KEYBOARD_MIN, TURN_SETTLE_MS, frameOf, onKeyboard, trackViewport } from "zanni-react";
import { rootVar } from "../../../packages/react/src/rootvars";

const varOf = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name);

class FakeViewport extends EventTarget {
  height = 844;
  offsetTop = 0;
  scale = 1;
  move(height: number, offsetTop = 0) {
    this.height = height;
    this.offsetTop = offsetTop;
    this.dispatchEvent(new Event("resize"));
  }
}

function install(vv: FakeViewport | null): void {
  Object.defineProperty(window, "visualViewport", { value: vv, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
}

function typing(): HTMLTextAreaElement {
  const input = document.createElement("textarea");
  document.body.appendChild(input);
  input.focus();
  return input;
}

afterEach(() => {
  document.querySelectorAll("textarea").forEach((n) => n.remove());
  document.documentElement.removeAttribute("data-keyboard");
  for (const n of ["--zr-vv-h", "--zr-vv-top", "--zr-kb"]) rootVar(n, null);
});

describe("frameOf", () => {
  it("reads the keyboard as the layout height the visual viewport gave up", () => {
    expect(frameOf({ height: 844, offsetTop: 0, scale: 1 }, 844)).toEqual({ height: 844, top: 0, inset: 0, keyboard: false });
    expect(frameOf({ height: 508, offsetTop: 0, scale: 1 }, 844)).toEqual({ height: 508, top: 0, inset: 336, keyboard: true });
    expect(frameOf({ height: 508, offsetTop: 60, scale: 1 }, 844)).toEqual({ height: 508, top: 60, inset: 276, keyboard: true });
  });

  it("keeps the keyboard up while the visual viewport pans over the page", () => {
    expect(frameOf({ height: 508, offsetTop: 300, scale: 1 }, 844)).toEqual({ height: 508, top: 300, inset: 36, keyboard: true });
    expect(frameOf({ height: 508, offsetTop: 336, scale: 1 }, 844).keyboard).toBe(true);
  });

  it("sees the keyboard of a home screen app whose window shrinks with it, but only while typing", () => {
    expect(frameOf({ height: 516, offsetTop: 0, scale: 1 }, 516, 852, true)).toEqual({ height: 516, top: 0, inset: 0, keyboard: true });
    expect(frameOf({ height: 516, offsetTop: 0, scale: 1 }, 516, 852, false).keyboard).toBe(false);
    expect(frameOf({ height: 800, offsetTop: 0, scale: 1 }, 800, 852, true).keyboard).toBe(false);
  });

  it("sees it as well when iOS counts the scroll into the viewport's top, as an iPhone 15 on iOS 27.2 does", () => {
    expect(frameOf({ height: 424, offsetTop: 369, scale: 1 }, 424, 793, true)).toEqual({ height: 424, top: 0, inset: 0, keyboard: true });
    expect(frameOf({ height: 424, offsetTop: 369, scale: 1 }, 424, 793, true, 369)).toEqual({ height: 424, top: 369, inset: 0, keyboard: true });
    expect(frameOf({ height: 424, offsetTop: 369, scale: 1 }, 424, 793, false).keyboard).toBe(false);
  });

  it("does not mistake a small shrink for a keyboard, or a pinch zoom for either", () => {
    expect(frameOf({ height: 844 - KEYBOARD_MIN + 1, offsetTop: 0, scale: 1 }, 844).keyboard).toBe(false);
    expect(frameOf({ height: 400, offsetTop: 0, scale: 2 }, 844)).toEqual({ height: 844, top: 0, inset: 0, keyboard: false });
  });
});

describe("trackViewport", () => {
  it("writes the viewport variables and the keyboard flag as the visual viewport moves", () => {
    const vv = new FakeViewport();
    install(vv);
    const root = document.documentElement;
    const stop = trackViewport(root);
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    typing();
    vv.move(508, 40);
    expect(varOf("--zr-vv-h")).toBe("508px");
    expect(varOf("--zr-vv-top")).toBe("40px");
    expect(varOf("--zr-kb")).toBe("296px");
    expect(root.hasAttribute("data-keyboard")).toBe(true);
    vv.move(844);
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    stop();
    expect(varOf("--zr-vv-h")).toBe("");
    vv.move(300);
    expect(varOf("--zr-vv-h")).toBe("");
  });

  it("tells listeners when the keyboard opens and closes, once per change", () => {
    const vv = new FakeViewport();
    install(vv);
    const seen: boolean[] = [];
    const off = onKeyboard((open) => seen.push(open));
    const stop = trackViewport();
    typing();
    vv.move(500);
    vv.move(480);
    vv.move(844);
    expect(seen).toEqual([true, false]);
    off();
    vv.move(500);
    expect(seen).toEqual([true, false]);
    stop();
  });

  it("tells no close when the viewport's top moves after the window has shrunk with the keyboard", () => {
    const vv = new FakeViewport();
    install(vv);
    const seen: boolean[] = [];
    const off = onKeyboard((open) => seen.push(open));
    const stop = trackViewport();
    typing();
    Object.defineProperty(window, "innerHeight", { value: 475, configurable: true });
    vv.move(475);
    vv.move(475, 369);
    expect(seen).toEqual([true]);
    expect(document.documentElement.hasAttribute("data-keyboard")).toBe(true);
    expect(varOf("--zr-vv-h")).toBe("475px");
    expect(varOf("--zr-vv-top")).toBe("0px");
    off();
    stop();
  });

  it("reads the viewport again when the page returns from the background", () => {
    const vv = new FakeViewport();
    install(vv);
    const stop = trackViewport();
    typing();
    vv.height = 508;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(varOf("--zr-vv-h")).toBe("508px");
    stop();
  });

  it("holds the keyboard open when the window shrinks with it, and gives the height back after", () => {
    const vv = new FakeViewport();
    install(vv);
    const root = document.documentElement;
    const input = document.createElement("textarea");
    document.body.appendChild(input);
    const stop = trackViewport(root);
    input.focus();
    Object.defineProperty(window, "innerHeight", { value: 508, configurable: true });
    vv.move(508);
    expect(root.hasAttribute("data-keyboard")).toBe(true);
    expect(varOf("--zr-vv-h")).toBe("508px");
    expect(varOf("--zr-kb")).toBe("");
    input.blur();
    Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
    vv.move(844);
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    expect(varOf("--zr-vv-h")).toBe("");
    stop();
    input.remove();
  });

  it("puts a page the keyboard scrolled back at the top before it pins the shell", () => {
    const vv = new FakeViewport();
    install(vv);
    const to = vi.spyOn(window, "scrollTo").mockImplementation(() => {
      Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
    });
    const stop = trackViewport();
    typing();
    Object.defineProperty(window, "scrollY", { value: 336, configurable: true });
    vv.move(508, 0);
    expect(to).toHaveBeenCalledWith(0, 0);
    expect(varOf("--zr-kb")).toBe("336px");
    stop();
    to.mockRestore();
  });

  it("reads the viewport again after a turn whose last event still saw the old orientation", () => {
    vi.useFakeTimers();
    const vv = new FakeViewport();
    install(vv);
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    const root = document.documentElement;
    const stop = trackViewport(root);
    typing();
    Object.defineProperty(window, "innerWidth", { value: 844, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 390, configurable: true });
    vv.move(390);
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
    window.dispatchEvent(new Event("resize"));
    expect(root.hasAttribute("data-keyboard")).toBe(true);
    vv.height = 844;
    vi.advanceTimersByTime(100);
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    expect(varOf("--zr-vv-h")).toBe("");
    expect(varOf("--zr-kb")).toBe("");
    vi.advanceTimersByTime(TURN_SETTLE_MS);
    expect(vi.getTimerCount()).toBe(0);
    stop();
    vi.useRealTimers();
  });

  it("opens no keyboard while nothing takes typing, whatever a stale or empty reading says", () => {
    const vv = new FakeViewport();
    install(vv);
    const root = document.documentElement;
    const seen: boolean[] = [];
    const off = onKeyboard((open) => seen.push(open));
    const stop = trackViewport(root);
    for (const height of [390, 0, 8, 1200]) {
      vv.move(height);
      expect(root.hasAttribute("data-keyboard")).toBe(false);
      expect(varOf("--zr-vv-h")).toBe("");
      expect(varOf("--zr-kb")).toBe("");
    }
    expect(seen).toEqual([]);
    off();
    stop();
  });

  it("never sits the composer in a viewport of 48 px or less, even while typing, and lets the keyboard go", () => {
    const vv = new FakeViewport();
    install(vv);
    const root = document.documentElement;
    const seen: boolean[] = [];
    const off = onKeyboard((open) => seen.push(open));
    const stop = trackViewport(root);
    typing();
    vv.move(508);
    for (const height of [0, 8, 47, 48]) {
      vv.move(height);
      expect(root.hasAttribute("data-keyboard")).toBe(false);
      expect(varOf("--zr-vv-h")).toBe("");
      expect(varOf("--zr-kb")).toBe("");
    }
    expect(seen).toEqual([true, false]);
    off();
    stop();
  });

  it("dismisses once when readings are invalid from the first focus, though no keyboard was ever counted", () => {
    const vv = new FakeViewport();
    install(vv);
    const root = document.documentElement;
    const seen: boolean[] = [];
    const off = onKeyboard((open) => seen.push(open));
    const stop = trackViewport(root);
    vv.height = 0;
    typing();
    expect(seen).toEqual([false]);
    vv.move(8);
    vv.move(0);
    expect(seen).toEqual([false]);
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    expect(varOf("--zr-vv-h")).toBe("");
    expect(varOf("--zr-kb")).toBe("");
    off();
    stop();
  });

  it("dismisses once per invalid episode: a re-focus while the reading stays invalid keeps the keyboard, a valid reading re-arms", () => {
    const vv = new FakeViewport();
    install(vv);
    const seen: boolean[] = [];
    const off = onKeyboard((open) => seen.push(open));
    const stop = trackViewport();
    vv.height = 0;
    const input = typing();
    input.blur();
    input.focus();
    vv.move(0);
    expect(seen).toEqual([false]);
    vv.move(508);
    expect(seen).toEqual([false, true]);
    vv.move(0);
    expect(seen).toEqual([false, true, false]);
    input.blur();
    input.focus();
    vv.move(8);
    expect(seen).toEqual([false, true, false]);
    off();
    stop();
  });

  it("never reports the keyboard closed while valid readings settle through a turn", () => {
    vi.useFakeTimers();
    const vv = new FakeViewport();
    install(vv);
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    const seen: boolean[] = [];
    const off = onKeyboard((open) => seen.push(open));
    const stop = trackViewport();
    typing();
    vv.move(508);
    Object.defineProperty(window, "innerWidth", { value: 844, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 390, configurable: true });
    for (const height of [250, 220, 191]) {
      vv.move(height);
      vi.advanceTimersByTime(100);
    }
    vi.advanceTimersByTime(TURN_SETTLE_MS + 100);
    expect(seen).toEqual([true]);
    expect(varOf("--zr-vv-h")).toBe("191px");
    off();
    stop();
    vi.useRealTimers();
  });

  it("waits out an empty reading in a turn with the keyboard kept, and lets it go when the reading never comes", () => {
    vi.useFakeTimers();
    const vv = new FakeViewport();
    install(vv);
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    const root = document.documentElement;
    const seen: boolean[] = [];
    const off = onKeyboard((open) => seen.push(open));
    const stop = trackViewport(root);
    typing();
    vv.move(508);
    Object.defineProperty(window, "innerWidth", { value: 844, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 390, configurable: true });
    vv.move(0);
    expect(root.hasAttribute("data-keyboard")).toBe(true);
    expect(varOf("--zr-vv-h")).toBe("390px");
    expect(varOf("--zr-kb")).toBe("");
    expect(seen).toEqual([true]);
    vi.advanceTimersByTime(TURN_SETTLE_MS + 100);
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    expect(seen).toEqual([true, false]);
    off();
    stop();
    vi.useRealTimers();
  });

  it("keeps counting a keyboard that is still closing after the blur", () => {
    const vv = new FakeViewport();
    install(vv);
    const root = document.documentElement;
    const stop = trackViewport(root);
    const input = typing();
    vv.move(508);
    input.blur();
    vv.move(600);
    expect(root.hasAttribute("data-keyboard")).toBe(true);
    vv.move(844);
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    stop();
  });

  it("keeps the keyboard through a turn back whose innerHeight is stuck in the old orientation", () => {
    const vv = new FakeViewport();
    install(vv);
    const rect = Element.prototype.getBoundingClientRect;
    const probe = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return this.classList.contains("zr-rest-probe") ? ({ height: 844 } as DOMRect) : rect.call(this);
    });
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    const root = document.documentElement;
    const seen: boolean[] = [];
    const off = onKeyboard((open) => seen.push(open));
    const stop = trackViewport(root);
    typing();
    vv.move(508);
    Object.defineProperty(window, "innerWidth", { value: 844, configurable: true });
    vv.move(191);
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 390, configurable: true });
    vv.move(508);
    expect(root.hasAttribute("data-keyboard")).toBe(true);
    expect(varOf("--zr-vv-h")).toBe("508px");
    expect(seen).toEqual([true]);
    off();
    stop();
    probe.mockRestore();
  });

  it("lets a keyboard still counted after a blur go on the turn that follows", () => {
    const vv = new FakeViewport();
    install(vv);
    Object.defineProperty(window, "innerWidth", { value: 844, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 390, configurable: true });
    const root = document.documentElement;
    const seen: boolean[] = [];
    const off = onKeyboard((open) => seen.push(open));
    vv.height = 390;
    const stop = trackViewport(root);
    const input = typing();
    vv.move(191);
    input.blur();
    expect(root.hasAttribute("data-keyboard")).toBe(true);
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
    window.dispatchEvent(new Event("resize"));
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    expect(varOf("--zr-kb")).toBe("");
    expect(varOf("--zr-vv-h")).toBe("");
    expect(seen).toEqual([true, false]);
    off();
    stop();
  });

  it("lets a keyboard that never reports closing after a blur go when the re-read window ends", () => {
    vi.useFakeTimers();
    const vv = new FakeViewport();
    install(vv);
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    const root = document.documentElement;
    const stop = trackViewport(root);
    const input = typing();
    vv.move(508);
    input.blur();
    vi.advanceTimersByTime(TURN_SETTLE_MS / 2);
    expect(root.hasAttribute("data-keyboard")).toBe(true);
    vi.advanceTimersByTime(TURN_SETTLE_MS);
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    expect(varOf("--zr-kb")).toBe("");
    expect(vi.getTimerCount()).toBe(0);
    stop();
    vi.useRealTimers();
  });

  it("after a turn, takes no typed reading taller than the window CSS lays out, and lets the keyboard go if it stays", () => {
    vi.useFakeTimers();
    const vv = new FakeViewport();
    install(vv);
    const rect = Element.prototype.getBoundingClientRect;
    let laidOut = 844;
    const probe = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return this.classList.contains("zr-rest-probe") ? ({ height: laidOut } as DOMRect) : rect.call(this);
    });
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    const root = document.documentElement;
    const seen: boolean[] = [];
    const off = onKeyboard((open) => seen.push(open));
    const stop = trackViewport(root);
    typing();
    vv.move(508);
    laidOut = 390;
    Object.defineProperty(window, "innerWidth", { value: 844, configurable: true });
    window.dispatchEvent(new Event("resize"));
    expect(varOf("--zr-vv-h")).toBe("390px");
    expect(varOf("--zr-kb")).toBe("");
    expect(seen).toEqual([true]);
    vi.advanceTimersByTime(TURN_SETTLE_MS + 100);
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    expect(seen).toEqual([true, false]);
    off();
    stop();
    probe.mockRestore();
    vi.useRealTimers();
  });

  it("clears the re-read timer when it stops in the middle of a turn", () => {
    vi.useFakeTimers();
    const vv = new FakeViewport();
    install(vv);
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    const stop = trackViewport();
    Object.defineProperty(window, "innerWidth", { value: 844, configurable: true });
    window.dispatchEvent(new Event("orientationchange"));
    expect(vi.getTimerCount()).toBe(1);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    vv.height = 300;
    vi.advanceTimersByTime(TURN_SETTLE_MS);
    expect(varOf("--zr-vv-h")).toBe("");
    vi.useRealTimers();
  });

  it("does nothing where there is no visual viewport", () => {
    install(null);
    const stop = vi.fn(trackViewport());
    expect(() => stop()).not.toThrow();
  });
});
