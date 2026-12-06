import { afterEach, describe, expect, it, vi } from "vitest";
import { transition } from "zanni-react";

afterEach(() => {
  Reflect.deleteProperty(document, "startViewTransition");
  vi.unstubAllGlobals();
});

describe("transition", () => {
  it("handles the ready promise, which a skipped transition rejects with AbortError, and leaves the others to report a failed update", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
    const watched = () => ({ catch: vi.fn() });
    const t = { ready: watched(), finished: watched(), updateCallbackDone: watched() };
    Object.defineProperty(document, "startViewTransition", { configurable: true, writable: true, value: vi.fn((cb: () => void) => {
      cb();
      return t;
    }) });
    const change = vi.fn();
    transition(change);
    expect(change).toHaveBeenCalledOnce();
    expect(t.ready.catch).toHaveBeenCalledOnce();
    expect(t.finished.catch).not.toHaveBeenCalled();
    expect(t.updateCallbackDone.catch).not.toHaveBeenCalled();
  });
});
