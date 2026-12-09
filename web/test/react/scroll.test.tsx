import { act, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { createRef, useEffect, useRef, type RefObject } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { watchScroll, useTranscriptScroll, type TranscriptScroll } from "zanni-react";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("watchScroll", () => {
  it("listens on the element for an element root and on the window for the page", () => {
    const box = document.createElement("div");
    const onBox = vi.fn();
    const stopBox = watchScroll(box, onBox);
    box.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("scroll"));
    expect(onBox).toHaveBeenCalledTimes(1);
    stopBox();
    box.dispatchEvent(new Event("scroll"));
    expect(onBox).toHaveBeenCalledTimes(1);

    const onPage = vi.fn();
    const stopPage = watchScroll(document.documentElement, onPage);
    document.documentElement.dispatchEvent(new Event("scroll"));
    expect(onPage, "a scroll event dispatched on the page element never reaches a listener there").toHaveBeenCalledTimes(0);
    window.dispatchEvent(new Event("scroll"));
    expect(onPage).toHaveBeenCalledTimes(1);
    stopPage();
  });
});

interface Turn {
  turn: number;
  key: string;
}

function turnsOf(n: number, from = 1): Turn[] {
  return Array.from({ length: n }, (_, i) => ({ turn: from + i, key: "t" + (from + i) }));
}

interface Sizes {
  height: number;
  client: number;
  width: number;
}

function geometry(root: HTMLElement, sizes: Sizes) {
  Object.defineProperty(root, "scrollHeight", { configurable: true, get: () => sizes.height });
  Object.defineProperty(root, "clientHeight", { configurable: true, get: () => sizes.client });
  Object.defineProperty(root, "clientWidth", { configurable: true, get: () => sizes.width });
}

function Harness({ turns, sizes, out }: { turns: Turn[]; sizes: Sizes; out: { current: TranscriptScroll | null } }) {
  const pane: RefObject<HTMLElement | null> = createRef();
  const scroll = useTranscriptScroll(turns, pane, true);
  out.current = scroll;
  useEffect(() => {
    geometry(document.querySelector<HTMLElement>("[data-zr-scroll]")!, sizes);
  });
  return (
    <div data-zr-scroll="">
      <main ref={pane as RefObject<HTMLElement>}>
        <ol className="nodi-turns">
          {scroll.spans.flatMap(([from, to]) => turns.slice(from, to).map((t) => <li key={t.key} className="nodi-turn" data-turn={t.turn} />))}
        </ol>
      </main>
    </div>
  );
}

function scene(count: number) {
  const sizes = { height: 5000, client: 800, width: 0 };
  const out: { current: TranscriptScroll | null } = { current: null };
  const view = render(<Harness turns={turnsOf(count)} sizes={sizes} out={out} />);
  const root = view.container.querySelector<HTMLElement>("[data-zr-scroll]")!;
  geometry(root, sizes);
  const again = Object.assign((n: number) => view.rerender(<Harness turns={turnsOf(n)} sizes={sizes} out={out} />), {
    from: (from: number, n: number) => view.rerender(<Harness turns={turnsOf(n, from)} sizes={sizes} out={out} />),
  });
  return { root, sizes, out, again };
}

describe("useTranscriptScroll", () => {
  it("keeps the end under the reader while the content grows, until the reader lets go", () => {
    const { root, sizes, again } = scene(12);
    again(13);
    expect(root.scrollTop).toBe(4200);
    sizes.height = 6000;
    again(14);
    expect(root.scrollTop).toBe(5200);

    act(() => {
      window.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
    });
    sizes.height = 7000;
    again(15);
    expect(root.scrollTop, "after a wheel up the view stays where the reader left it").toBe(5200);
  });

  it("holds the view still under a finger on the transcript while the content grows, and follows again when it lifts", () => {
    const { root, sizes, again } = scene(12);
    again(13);
    expect(root.scrollTop).toBe(4200);
    act(() => {
      root.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
    });
    sizes.height = 6000;
    again(14);
    expect(root.scrollTop, "the reply does not slide the text under a finger that has not moved yet").toBe(4200);
    act(() => {
      root.dispatchEvent(new TouchEvent("touchend", { bubbles: true }));
    });
    expect(root.scrollTop, "a finger that lifts without reading up leaves the end followed").toBe(5200);
    sizes.height = 7000;
    again(15);
    expect(root.scrollTop).toBe(6200);
  });

  it("ends a hold on touchcancel the way a lift does", () => {
    const { root, sizes, again } = scene(12);
    again(13);
    act(() => {
      root.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
    });
    sizes.height = 6000;
    again(14);
    act(() => {
      root.dispatchEvent(new TouchEvent("touchcancel", { bubbles: true }));
    });
    expect(root.scrollTop).toBe(5200);
  });

  it("holds until the last finger lifts", () => {
    const { root, sizes, again } = scene(12);
    again(13);
    const finger = (n: number) => Array.from({ length: n }, () => ({}) as Touch);
    act(() => {
      root.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
      root.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: finger(2) }));
      root.dispatchEvent(new TouchEvent("touchend", { bubbles: true, touches: finger(1) }));
    });
    sizes.height = 6000;
    again(14);
    expect(root.scrollTop, "one finger still rests after the other lifted").toBe(4200);
    act(() => {
      root.dispatchEvent(new TouchEvent("touchend", { bubbles: true }));
    });
    expect(root.scrollTop).toBe(5200);
  });

  it("leaves a reader who read up where they are when the finger lifts", () => {
    const { root, sizes, again } = scene(12);
    again(13);
    act(() => {
      root.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
      root.dispatchEvent(new TouchEvent("touchmove", { bubbles: true, touches: [{ clientY: 40 } as Touch] }));
      root.scrollTop = 3900;
      root.dispatchEvent(new Event("scroll"));
      root.dispatchEvent(new TouchEvent("touchend", { bubbles: true }));
    });
    sizes.height = 6000;
    again(14);
    expect(root.scrollTop).toBe(3900);
  });

  it("drops a hold when the transcript stops being followed", () => {
    const sizes = { height: 5000, client: 800, width: 0 };
    const out: { current: TranscriptScroll | null } = { current: null };
    const Live = ({ on, n }: { on: boolean; n: number }) => {
      const pane = useRef<HTMLElement | null>(null);
      const scroll = useTranscriptScroll(turnsOf(n), pane, on);
      out.current = scroll;
      useEffect(() => geometry(document.querySelector<HTMLElement>("[data-zr-scroll]")!, sizes));
      return (
        <div data-zr-scroll="">
          <main ref={pane}>
            <ol className="nodi-turns" />
          </main>
        </div>
      );
    };
    const view = render(<Live on n={12} />);
    const root = view.container.querySelector<HTMLElement>("[data-zr-scroll]")!;
    geometry(root, sizes);
    view.rerender(<Live on n={13} />);
    act(() => {
      root.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
    });
    view.rerender(<Live on={false} n={13} />);
    view.rerender(<Live on n={13} />);
    sizes.height = 6000;
    view.rerender(<Live on n={14} />);
    expect(root.scrollTop).toBe(5200);
  });

  it("lets a Latest tap reach the end under a hold whose touchend never came", () => {
    const { root, sizes, out, again } = scene(12);
    again(13);
    act(() => {
      root.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
    });
    sizes.height = 6000;
    again(14);
    expect(root.scrollTop).toBe(4200);
    act(() => out.current!.toEnd());
    expect(root.scrollTop, "Latest goes to the end though the finger's end was lost").toBe(5200);
    sizes.height = 7000;
    again(15);
    expect(root.scrollTop, "and the end is followed after it").toBe(6200);
  });

  it("drops a lost hold at the next touch that starts outside the transcript", () => {
    const { root, sizes, again } = scene(12);
    again(13);
    act(() => {
      root.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
      document.body.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
    });
    sizes.height = 6000;
    again(14);
    expect(root.scrollTop).toBe(5200);
  });

  it("drops a hold when the page is hidden", () => {
    const { root, sizes, again } = scene(12);
    again(13);
    act(() => {
      root.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
    });
    const state = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    state.mockReturnValue("visible");
    sizes.height = 6000;
    again(14);
    expect(root.scrollTop).toBe(5200);
  });

  it("keeps following while a finger rests outside the transcript, on the composer or the pit", () => {
    const { root, sizes, again } = scene(12);
    again(13);
    act(() => {
      document.body.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
    });
    sizes.height = 6000;
    again(14);
    expect(root.scrollTop).toBe(5200);
    act(() => {
      document.body.dispatchEvent(new TouchEvent("touchend", { bubbles: true }));
    });
  });

  it("lets go on Shift+Space, the page-up key, before its scroll lands", () => {
    const { root, sizes, again } = scene(12);
    again(13);
    act(() => {
      root.dispatchEvent(new KeyboardEvent("keydown", { key: " ", shiftKey: true, bubbles: true }));
    });
    sizes.height = 6000;
    again(14);
    expect(root.scrollTop, "a streaming reply does not pull a reader who paged up back to the end").toBe(4200);
  });

  it("lets go when the view moves far from the end without a gesture, and shows the pill", () => {
    const { root, out, again } = scene(12);
    again(13);
    expect(out.current!.away).toBe(false);
    act(() => {
      root.scrollTop = 100;
      root.dispatchEvent(new Event("scroll"));
    });
    expect(out.current!.away).toBe(true);
    again(14);
    expect(root.scrollTop, "a commit does not pull a reader who scrolled away back to the end").toBe(100);
  });

  function evicted() {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(376);
    const { root, sizes, out, again } = scene(12);
    again(13);
    expect(root.scrollTop).toBe(4200);
    const shed = (from: number, n: number) => {
      out.current!.shifting();
      sizes.height = 3000;
      again.from(from, n);
    };
    return { root, sizes, out, again, shed };
  }

  const jump = (root: HTMLElement, to: number) =>
    act(() => {
      root.scrollTop = to;
      root.dispatchEvent(new Event("scroll"));
    });

  it("keeps the view still under a resting finger through an eviction, still following once it lifts", () => {
    const { root, sizes, out, again } = evicted();
    act(() => {
      root.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
    });
    sizes.height = 6000;
    again(14);
    expect(root.scrollTop).toBe(4200);
    out.current!.shifting();
    sizes.height = 4000;
    again.from(6, 9);
    jump(root, 2200);
    expect(root.scrollTop, "the eviction's jump is not carried on to the end under the finger").toBe(2200);
    expect(out.current!.readerAt(), "and the reader still follows the end").toBeUndefined();
    act(() => {
      root.dispatchEvent(new TouchEvent("touchend", { bubbles: true }));
    });
    expect(root.scrollTop).toBe(3200);
  });

  it("keeps a pinned reader at the end when an eviction above jumps the view up by no more than it shed", () => {
    const { root, sizes, out, again, shed } = evicted();
    shed(6, 8);
    expect(root.scrollTop).toBe(2200);
    jump(root, 2200 - 2000);
    expect(root.scrollTop, "the jump is the eviction's, not the reader's").toBe(2200);
    expect(out.current!.readerAt()).toBeUndefined();
    sizes.height = 4000;
    again.from(6, 9);
    expect(root.scrollTop).toBe(3200);
  });

  it("lets go when a gestureless scroll after an eviction moves further than the eviction shed", () => {
    const { root, out, shed } = evicted();
    shed(6, 8);
    jump(root, 0);
    expect(root.scrollTop, "a status-bar tap to the top stays at the top").toBe(0);
    expect(out.current!.readerAt()).toBeDefined();
  });

  it("re-pins once per eviction, so a later gestureless scroll stays where it is", () => {
    const { root, out, shed } = evicted();
    shed(6, 8);
    jump(root, 1000);
    expect(root.scrollTop).toBe(2200);
    jump(root, 1600);
    expect(root.scrollTop, "Shift+Space after the eviction's jump is the reader's").toBe(1600);
    expect(out.current!.readerAt()).toBeDefined();
  });

  it("does not re-pin on shifting alone, before any turn has gone", () => {
    const { root, sizes, out, again } = scene(12);
    again(13);
    act(() => out.current!.shifting());
    sizes.height = 3000;
    jump(root, 1000);
    expect(root.scrollTop).toBe(1000);
    expect(out.current!.readerAt()).toBeDefined();
  });

  it("forgets shifting after one turn change, so a later drop from paging or a refold is not read as a shed", () => {
    const { root, sizes, out, again } = evicted();
    act(() => out.current!.shifting());
    again(14);
    expect(root.scrollTop).toBe(4200);
    sizes.height = 3000;
    again.from(6, 8);
    expect(root.scrollTop).toBe(2200);
    jump(root, 200);
    expect(root.scrollTop, "the drop was not the eviction's, so the jump is the reader's").toBe(200);
    expect(out.current!.readerAt()).toBeDefined();
  });

  it("forgets shifting after a short timeout, so a late drop is not read as a shed", () => {
    const { root, sizes, out, again } = evicted();
    let now = performance.now();
    vi.spyOn(performance, "now").mockImplementation(() => now);
    act(() => out.current!.shifting());
    now += 600;
    sizes.height = 3000;
    again.from(6, 8);
    expect(root.scrollTop).toBe(2200);
    jump(root, 200);
    expect(root.scrollTop, "a drop long after shifting is not the eviction's").toBe(200);
    expect(out.current!.readerAt()).toBeDefined();
  });

  it("lets go on a wheel up inside the eviction's window", () => {
    const { root, out, shed } = evicted();
    shed(6, 8);
    act(() => {
      window.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
    });
    jump(root, 2160);
    expect(root.scrollTop).toBe(2160);
    expect(out.current!.readerAt()).toBeDefined();
  });

  it("still lets go on the same jump when nothing was evicted", () => {
    const { root, sizes, out, again } = scene(12);
    again(13);
    act(() => {
      sizes.height = 3000;
      root.scrollTop = 1000;
      root.dispatchEvent(new Event("scroll"));
    });
    expect(out.current!.readerAt()).toBeDefined();
  });

  const rotate = (root: HTMLElement, sizes: Sizes, to: { width: number; height: number; client: number; top: number }) =>
    act(() => {
      Object.assign(sizes, { width: to.width, height: to.height, client: to.client });
      root.scrollTop = to.top;
      root.dispatchEvent(new Event("scroll"));
    });

  it("keeps the end under the reader when a rotation's scroll arrives before the resize does", () => {
    const { root, sizes, out, again } = scene(12);
    again(13);
    expect(root.scrollTop).toBe(4200);
    rotate(root, sizes, { width: 844, height: 3000, client: 390, top: 1500 });
    expect(out.current!.readerAt(), "the drop is the new layout's, not the reader's").toBeUndefined();
    sizes.height = 3200;
    again(14);
    expect(root.scrollTop).toBe(2810);
    rotate(root, sizes, { width: 390, height: 6000, client: 800, top: 2000 });
    expect(out.current!.readerAt(), "nor is the drop on the way back").toBeUndefined();
    again(15);
    expect(root.scrollTop).toBe(5200);
  });

  it("lets go on a gestureless jump inside the rotation window when the layout did not move under it", () => {
    let now = performance.now();
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const { root, sizes, out, again } = scene(12);
    again(13);
    rotate(root, sizes, { width: 844, height: 3000, client: 390, top: 1500 });
    again(14);
    expect(root.scrollTop).toBe(2610);
    now += 50;
    jump(root, 300);
    expect(out.current!.readerAt(), "a find hit or a focus scroll right after a resize is the reader's").toBeDefined();
    again(15);
    expect(root.scrollTop).toBe(300);
  });

  it("toEnd pins again and scrolls to the end once the commit has measured", () => {
    const { root, out, again } = scene(12);
    again(13);
    act(() => {
      root.scrollTop = 100;
      root.dispatchEvent(new Event("scroll"));
    });
    again(14);
    expect(root.scrollTop).toBe(100);
    act(() => out.current!.toEnd());
    expect(root.scrollTop).toBe(4200);
    expect(out.current!.away).toBe(false);
  });

  it("says which turn an unpinned reader is on, and nothing while the end is followed", () => {
    const { root, out, again } = scene(12);
    again(13);
    expect(out.current!.readerAt()).toBeUndefined();
    act(() => {
      root.scrollTop = 100;
      root.dispatchEvent(new Event("scroll"));
    });
    again(14);
    const at = out.current!.readerAt();
    expect(at).toBeGreaterThanOrEqual(1);
    expect(at).toBeLessThan(14);
    act(() => out.current!.toEnd());
    expect(out.current!.readerAt()).toBeUndefined();
  });

  it("draws the turns a jump lands on before the frame paints, not the spacer above the window", async () => {
    const { root, again } = scene(40);
    again(41);
    expect(root.scrollTop).toBe(4200);
    expect(root.querySelector('.nodi-turn[data-turn="1"]'), "the window starts near the end").toBeNull();
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const acting = env.IS_REACT_ACT_ENVIRONMENT;
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      root.scrollTop = 0;
      root.dispatchEvent(new Event("scroll"));
      await Promise.resolve();
      expect(root.querySelector('.nodi-turn[data-turn="1"]'), "the first turn is drawn by the microtask after the scroll, ahead of the frame's paint").not.toBeNull();
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = acting;
      await act(async () => {});
    }
  });

  it("draws the turns under the bottom of the view before the frame paints when only the top row is in the window", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(376);
    const { root, sizes, again } = scene(40);
    sizes.height = 16000;
    const list = () => root.querySelector<HTMLElement>(".nodi-turns")!;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const top = this === list() ? -root.scrollTop : 0;
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    again(40);
    act(() => {
      window.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
      root.scrollTop = 4000;
      root.dispatchEvent(new Event("scroll"));
    });
    await act(async () => {});
    const drawn = () => [...root.querySelectorAll<HTMLElement>(".nodi-turn")].map((t) => Number(t.dataset.turn));
    const last = Math.max(...drawn().filter((t) => t < 30));
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const acting = env.IS_REACT_ACT_ENVIRONMENT;
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      root.scrollTop = (last - 1) * 400 + 100;
      root.dispatchEvent(new Event("scroll"));
      await Promise.resolve();
      expect(drawn(), "the turn at the bottom of the view is drawn by the microtask after the scroll").toContain(last + 2);
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = acting;
      await act(async () => {});
    }
  });

  it("windows the turns around the end under one spacer", () => {
    const { out } = scene(40);
    const [near, far] = out.current!.spans;
    expect(near![1], "the window ends on the last turn").toBe(40);
    expect(near![0], "and starts well after the first").toBeGreaterThan(30);
    expect(near![2], "turns above the window are one spacer").toBe(true);
    expect(far![0], "nothing is left between the window and the tail").toBe(far![1]);
  });
});

describe("a finger hold that ends without its touchend", () => {
  const { cases } = JSON.parse(readFileSync("test/fixtures/scroll-hold-release.json", "utf8")) as { cases: { release: string; readerScrolledUp: boolean; scrollTop: number }[] };
  const ends: Record<string, (root: HTMLElement) => void> = {
    hidden: () => {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    },
    pagehide: () => {
      window.dispatchEvent(new Event("pagehide"));
    },
    "touch outside": () => {
      document.body.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
    },
    "second finger outside": () => {
      const down = new TouchEvent("touchstart", { bubbles: true });
      Object.defineProperty(down, "touches", { value: [{ clientY: 0 }, { clientY: 0 }] });
      document.body.dispatchEvent(down);
    },
    touchend: (root) => {
      root.dispatchEvent(new TouchEvent("touchend", { bubbles: true }));
    },
  };
  it.each(cases)("$release, reader scrolled up: $readerScrolledUp, leaves the view at $scrollTop", ({ release, readerScrolledUp, scrollTop }) => {
    const { root, sizes, again } = scene(12);
    again(13);
    act(() => {
      root.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
      if (readerScrolledUp) window.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
    });
    sizes.height = 6000;
    again(14);
    expect(root.scrollTop, "held: the reply does not slide the text").toBe(4200);
    act(() => ends[release]!(root));
    expect(root.scrollTop).toBe(scrollTop);
  });
});

describe("the listeners a hold adds", () => {
  it("leave nothing behind on the page or the window once the transcript unmounts", () => {
    const net = (spy: { mock: { calls: unknown[][] } }, type: string): number => spy.mock.calls.filter((c) => c[0] === type).length;
    const docAdd = vi.spyOn(document, "addEventListener");
    const docRemove = vi.spyOn(document, "removeEventListener");
    const winAdd = vi.spyOn(window, "addEventListener");
    const winRemove = vi.spyOn(window, "removeEventListener");
    const { unmount } = render(<Harness turns={turnsOf(3)} sizes={{ height: 5000, client: 800, width: 0 }} out={{ current: null }} />);
    expect(net(docAdd, "visibilitychange")).toBeGreaterThan(0);
    expect(net(winAdd, "pagehide")).toBeGreaterThan(0);
    unmount();
    expect(net(docRemove, "visibilitychange")).toBe(net(docAdd, "visibilitychange"));
    expect(net(winRemove, "pagehide")).toBe(net(winAdd, "pagehide"));
  });
});
