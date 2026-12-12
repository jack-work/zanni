import { act, createEvent, fireEvent as rtlFireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Button, PIT_HALF_MIN, Pit, Sheet, glyphs, pitDetents, pitDim, pitRubber, pitSettle, pitStep, pitStop, type PitFrame, type PitSnap } from "zanni-react";

type StampedInit = PointerEventInit & { timeStamp?: number };

function stamped(type: "pointerDown" | "pointerMove" | "pointerUp" | "pointerCancel") {
  return (target: Element | Window, init: StampedInit) => {
    const { timeStamp, ...rest } = init;
    const ev = createEvent[type](target, rest);
    if (timeStamp !== undefined) Object.defineProperty(ev, "timeStamp", { value: timeStamp });
    return rtlFireEvent(target, ev);
  };
}

const fireEvent = Object.assign((...args: Parameters<typeof rtlFireEvent>) => rtlFireEvent(...args), rtlFireEvent, {
  pointerDown: stamped("pointerDown"),
  pointerMove: stamped("pointerMove"),
  pointerUp: stamped("pointerUp"),
  pointerCancel: stamped("pointerCancel"),
});

const F: PitFrame = { view: 800, rest: 100, top: 0 };
const ALL: PitSnap[] = ["closed", "half", "full"];

describe("pit stops", () => {
  it("rests the head at the bottom, the middle, and the top", () => {
    expect(pitStop("closed", F)).toBe(0);
    expect(pitStop("half", F)).toBe(-300);
    expect(pitStop("full", F)).toBe(-700);
    expect(pitStop("full", { ...F, top: 47 })).toBe(-653);
  });

  it("offers half only when the screen is tall enough", () => {
    expect(pitDetents(ALL, PIT_HALF_MIN)).toEqual(ALL);
    expect(pitDetents(ALL, PIT_HALF_MIN - 1)).toEqual(["closed", "full"]);
    expect(pitDetents(["closed", "full"], 900)).toEqual(["closed", "full"]);
  });

  it("steps between the stops it offers without wrapping", () => {
    expect(pitStep("closed", 1, ALL)).toBe("half");
    expect(pitStep("half", 1, ALL)).toBe("full");
    expect(pitStep("full", 1, ALL)).toBe("full");
    expect(pitStep("closed", -1, ALL)).toBe("closed");
    expect(pitStep("closed", 1, ["closed", "full"])).toBe("full");
  });

  it("damps a pull past the top and refuses a push below the bottom", () => {
    expect(pitRubber(-400, F)).toBe(-400);
    expect(pitRubber(40, F)).toBe(0);
    const over = pitRubber(-900, F);
    expect(over).toBeLessThan(-700);
    expect(over).toBeGreaterThan(-900);
  });
});

describe("pitDim", () => {
  it("is nothing at the bottom and everything from the first open stop up", () => {
    expect(pitDim(0, F, ALL)).toBe(0);
    expect(pitDim(-150, F, ALL)).toBe(0.5);
    expect(pitDim(-300, F, ALL)).toBe(1);
    expect(pitDim(-700, F, ALL)).toBe(1);
    expect(pitDim(-760, F, ALL)).toBe(1);
  });

  it("never goes below nothing when the drawer is pushed down past the bottom", () => {
    expect(pitDim(40, F, ALL)).toBe(0);
  });

  it("reaches its full strength at full when there is no half stop", () => {
    expect(pitDim(-350, F, ["closed", "full"])).toBe(0.5);
    expect(pitDim(-700, F, ["closed", "full"])).toBe(1);
  });

  it("has nothing to dim when no stop is open", () => {
    expect(pitDim(-300, F, ["closed"])).toBe(0);
  });
});

describe("pitSettle", () => {
  it("rests on the nearest stop when released slowly", () => {
    expect(pitSettle(-100, 0, F, ALL)).toBe("closed");
    expect(pitSettle(-200, 0, F, ALL)).toBe("half");
    expect(pitSettle(-480, 0, F, ALL)).toBe("half");
    expect(pitSettle(-560, 0, F, ALL)).toBe("full");
  });

  it("lets a flick carry to the next stop in its direction", () => {
    expect(pitSettle(-30, -0.5, F, ALL)).toBe("half");
    expect(pitSettle(-320, -0.5, F, ALL)).toBe("full");
    expect(pitSettle(-650, 0.5, F, ALL)).toBe("half");
    expect(pitSettle(-280, 0.5, F, ALL)).toBe("closed");
  });

  it("lets a hard flick skip a stop", () => {
    expect(pitSettle(-30, -3, F, ALL)).toBe("full");
    expect(pitSettle(-680, 3, F, ALL)).toBe("closed");
  });

  it("goes straight between closed and full without a half stop", () => {
    expect(pitSettle(-200, 0, F, ["closed", "full"])).toBe("closed");
    expect(pitSettle(-400, 0, F, ["closed", "full"])).toBe("full");
    expect(pitSettle(-30, -0.5, F, ["closed", "full"])).toBe("full");
  });
});

function Harness({ head = true }: { head?: boolean }) {
  const [snap, setSnap] = useState<PitSnap>("closed");
  return (
    <Pit snap={snap} onSnapChange={setSnap} label="Controls" docked head={head ? <textarea aria-label="Message" defaultValue="draft" /> : undefined}>
      <Button>Inside</Button>
    </Pit>
  );
}

function drawer(): HTMLElement {
  return document.querySelector<HTMLElement>(".zr-pit")!;
}

function Modal() {
  const [snap, setSnap] = useState<PitSnap>("closed");
  return (
    <Pit snap={snap} onSnapChange={setSnap} label="Controls" docked={false} head={<textarea aria-label="Message" defaultValue="draft" />}>
      <Button>Inside</Button>
    </Pit>
  );
}

function veil(): HTMLElement {
  return document.querySelector<HTMLElement>(".zr-pit-scrim")!;
}

describe("the veil of a modal Pit", () => {
  afterEach(async () => {
    await new Promise((r) => setTimeout(r, 0));
    Object.defineProperty(window, "innerHeight", { value: 768, configurable: true });
  });

  it("is on the page before the first move and is not a part of any one gesture", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Modal />);
    const before = veil();
    expect(before).toBeTruthy();
    expect(before.hasAttribute("data-open")).toBe(false);
    const box = screen.getByRole("textbox", { name: "Message" });
    fireEvent.pointerDown(box, { pointerId: 2, button: 0, isPrimary: true, clientX: 100, clientY: 780, timeStamp: 0 });
    act(() => {
      fireEvent.pointerMove(window, { pointerId: 2, clientX: 100, clientY: 769, timeStamp: 100 });
    });
    expect(veil()).toBe(before);
    expect(Number(veil().style.opacity)).toBeGreaterThanOrEqual(0);
    expect(Number(veil().style.opacity)).toBeLessThan(0.1);
    expect(veil().style.transition).toBe("none");
  });

  it("follows the finger and then hands its strength to the stop the drawer settles on", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Modal />);
    const box = screen.getByRole("textbox", { name: "Message" });
    fireEvent.pointerDown(box, { pointerId: 2, button: 0, isPrimary: true, clientX: 100, clientY: 780, timeStamp: 0 });
    act(() => {
      fireEvent.pointerMove(window, { pointerId: 2, clientX: 100, clientY: 770, timeStamp: 100 });
    });
    act(() => {
      fireEvent.pointerMove(window, { pointerId: 2, clientX: 100, clientY: 630, timeStamp: 400 });
    });
    const halfway = Number(veil().style.opacity);
    expect(halfway).toBeGreaterThan(0.3);
    expect(halfway).toBeLessThan(0.7);
    act(() => {
      fireEvent.pointerMove(window, { pointerId: 2, clientX: 100, clientY: 480, timeStamp: 700 });
    });
    act(() => {
      fireEvent.pointerUp(window, { pointerId: 2, clientX: 100, clientY: 480, timeStamp: 1200 });
    });
    expect(drawer().getAttribute("data-snap")).toBe("half");
    expect(veil().hasAttribute("data-open")).toBe(true);
    expect(veil().style.opacity).toBe("");
    expect(veil().style.transition).toBe("");
    expect(veil().getAttribute("style")).toBeNull();
  });

  it("settles a flick by its speed, and the same flick held still before it lifts by its position", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    const flick = (lift: number) => {
      const { unmount } = render(<Modal />);
      const box = screen.getByRole("textbox", { name: "Message" });
      fireEvent.pointerDown(box, { pointerId: 2, button: 0, isPrimary: true, clientX: 100, clientY: 780, timeStamp: 1000 });
      for (let i = 1; i <= 5; i++)
        act(() => {
          fireEvent.pointerMove(window, { pointerId: 2, clientX: 100, clientY: 780 - 20 * i, timeStamp: 1000 + 16 * i });
        });
      act(() => {
        fireEvent.pointerUp(window, { pointerId: 2, clientX: 100, clientY: 680, timeStamp: 1080 + lift });
      });
      const snap = drawer().getAttribute("data-snap");
      unmount();
      return snap;
    };
    expect(flick(1), "100 px in 80 ms carries to half").toBe("half");
    expect(flick(200), "held still for 200 ms, the speed is zero and 100 px is nearest closed").toBe("closed");
  });

  it("lets a short pull fall back without ever showing more than it was given", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Modal />);
    const box = screen.getByRole("textbox", { name: "Message" });
    fireEvent.pointerDown(box, { pointerId: 2, button: 0, isPrimary: true, clientX: 100, clientY: 780, timeStamp: 0 });
    act(() => {
      fireEvent.pointerMove(window, { pointerId: 2, clientX: 100, clientY: 740, timeStamp: 400 });
    });
    const held = Number(veil().style.opacity);
    expect(held).toBeLessThan(0.2);
    act(() => {
      fireEvent.pointerUp(window, { pointerId: 2, clientX: 100, clientY: 740, timeStamp: 900 });
    });
    expect(drawer().getAttribute("data-snap")).toBe("closed");
    expect(veil().hasAttribute("data-open")).toBe(false);
    expect(veil().getAttribute("style")).toBeNull();
  });

  it("opens with the drawer from the knob", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Modal />);
    fireEvent.click(drawer().querySelector(".zr-pit-knob")!);
    expect(veil().hasAttribute("data-open")).toBe(true);
  });
});

describe("Pit", () => {
  afterEach(() => {
    Object.defineProperty(window, "innerHeight", { value: 768, configurable: true });
  });

  it("is one element whose head is the composer, with no dialog while closed", () => {
    render(<Harness />);
    expect(document.querySelectorAll(".zr-pit").length).toBe(1);
    expect(drawer().querySelector(".zr-pit-head textarea")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("Inside")).toBeNull();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("names the knob for what it will do, and offers a visible Close while open", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Harness />);
    const knob = drawer().querySelector<HTMLElement>(".zr-pit-knob")!;
    expect(knob.getAttribute("aria-label")).toBe("Open controls");
    fireEvent.click(knob);
    expect(knob.getAttribute("aria-label")).toBe("Expand controls");
    fireEvent.click(knob);
    expect(knob.getAttribute("aria-label")).toBe("Close controls");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(drawer().getAttribute("data-snap")).toBe("closed");
    expect(knob.getAttribute("aria-label")).toBe("Open controls");
  });

  it("opens once from a pen tap and does not toggle back on the click that follows", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Harness />);
    const knob = drawer().querySelector<HTMLElement>(".zr-pit-knob")!;
    fireEvent.pointerDown(knob, { pointerId: 4, pointerType: "pen", button: 0, isPrimary: true, clientX: 100, clientY: 100 });
    fireEvent.pointerUp(knob, { pointerId: 4, pointerType: "pen", clientX: 100, clientY: 100 });
    fireEvent.click(knob);
    expect(drawer().getAttribute("data-snap")).toBe("half");
  });

  it("opens from the knob, steps with the arrows, and closes on Escape", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Harness />);
    const knob = screen.getByRole("button", { name: "Open controls" });
    expect(knob.getAttribute("aria-keyshortcuts")).toBe("ArrowUp ArrowDown");
    knob.focus();
    fireEvent.click(knob);
    const dialog = screen.getByRole("dialog", { name: "Controls" });
    expect(dialog).toBe(drawer());
    expect(dialog.getAttribute("data-snap")).toBe("half");
    expect(knob.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(screen.getByText("Inside"));
    fireEvent.keyDown(knob, { key: "ArrowUp" });
    expect(drawer().getAttribute("data-snap")).toBe("full");
    fireEvent.keyDown(knob, { key: "ArrowDown" });
    expect(drawer().getAttribute("data-snap")).toBe("half");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(drawer().getAttribute("data-snap")).toBe("closed");
    expect(knob.getAttribute("aria-expanded")).toBe("false");
  });

  it("leaves the arrows to a sheet drawn over the pit, so a key behind the sheet steps nothing", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(
      <>
        <Harness />
        <Sheet open onClose={() => {}} title="Commands" label="Commands">
          <Button>Help row</Button>
        </Sheet>
      </>,
    );
    const knob = document.querySelector<HTMLElement>(".zr-pit-knob")!;
    const up = createEvent.keyDown(knob, { key: "ArrowUp" });
    rtlFireEvent(knob, up);
    expect(drawer().getAttribute("data-snap")).toBe("closed");
    expect(up.defaultPrevented, "the key is left for the sheet on top").toBe(false);
  });

  it("steps once per press and leaves modified arrows to the browser", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Harness />);
    const knob = document.querySelector<HTMLElement>(".zr-pit-knob")!;
    for (const mod of ["altKey", "ctrlKey", "metaKey"] as const) {
      const ev = createEvent.keyDown(knob, { key: "ArrowUp", [mod]: true });
      rtlFireEvent(knob, ev);
      expect(drawer().getAttribute("data-snap"), mod + " with ArrowUp").toBe("closed");
      expect(ev.defaultPrevented, mod + " with ArrowUp stays the browser's").toBe(false);
    }
    fireEvent.keyDown(knob, { key: "ArrowUp" });
    expect(drawer().getAttribute("data-snap")).toBe("half");
    fireEvent.keyDown(knob, { key: "ArrowUp", repeat: true });
    expect(drawer().getAttribute("data-snap"), "a held arrow does not race through the stops").toBe("half");
  });

  it("a docked pit at full covers the page, so it is modal and Tab stays in it; at half the page beside it stays reachable", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(
      <>
        <button type="button">Behind</button>
        <Harness />
      </>,
    );
    const knob = screen.getByRole("button", { name: "Open controls" });
    fireEvent.click(knob);
    expect(drawer().getAttribute("aria-modal")).toBe("false");
    const last = () => [...drawer().querySelectorAll<HTMLElement>("button:not(:disabled), textarea")].pop()!;
    last().focus();
    expect(fireEvent.keyDown(document, { key: "Tab" })).toBe(true);
    fireEvent.click(knob);
    expect(drawer().getAttribute("data-snap")).toBe("full");
    expect(drawer().getAttribute("aria-modal")).toBe("true");
    last().focus();
    expect(fireEvent.keyDown(document, { key: "Tab" })).toBe(false);
    expect(drawer().contains(document.activeElement)).toBe(true);
  });

  it("a docked pit that grows from half to full pulls focus in from the page it now covers", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(
      <>
        <button type="button">Behind</button>
        <Harness />
      </>,
    );
    const knob = screen.getByRole("button", { name: "Open controls" });
    fireEvent.click(knob);
    expect(drawer().getAttribute("data-snap")).toBe("half");
    screen.getByRole("button", { name: "Behind" }).focus();
    fireEvent.click(knob);
    expect(drawer().getAttribute("data-snap")).toBe("full");
    expect(drawer().contains(document.activeElement)).toBe(true);
  });

  it("what a covering pit hides goes inert, and comes back when the pit stops covering it", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(
      <>
        <button type="button">Behind</button>
        <Harness />
      </>,
    );
    const behind = screen.getByRole("button", { name: "Behind" });
    const knob = screen.getByRole("button", { name: "Open controls" });
    fireEvent.click(knob);
    expect(behind.hasAttribute("inert")).toBe(false);
    fireEvent.click(knob);
    expect(drawer().getAttribute("data-snap")).toBe("full");
    expect(behind.hasAttribute("inert")).toBe(true);
    fireEvent.click(knob);
    expect(drawer().getAttribute("data-snap")).toBe("closed");
    expect(behind.hasAttribute("inert")).toBe(false);
  });

  it("cycles closed, half, full and closed again from taps on the knob, so full needs no drag", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Harness />);
    const knob = screen.getByRole("button", { name: "Open controls" });
    const seen: (string | null)[] = [];
    for (let i = 0; i < 4; i++) {
      fireEvent.click(knob);
      seen.push(drawer().getAttribute("data-snap"));
    }
    expect(seen).toEqual(["half", "full", "closed", "half"]);
  });

  it("opens straight to full on a short screen", () => {
    Object.defineProperty(window, "innerHeight", { value: PIT_HALF_MIN - 40, configurable: true });
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Open controls" }));
    expect(drawer().getAttribute("data-snap")).toBe("full");
  });

  it("keeps the composer focused when it opens over a draft", () => {
    render(<Harness />);
    const box = screen.getByRole("textbox", { name: "Message" });
    box.focus();
    fireEvent.click(screen.getByRole("button", { name: "Open controls" }));
    expect(drawer().hasAttribute("data-open")).toBe(true);
    expect(document.activeElement).toBe(box);
    expect((box as HTMLTextAreaElement).value).toBe("draft");
  });

  it("follows a drag from anywhere on the head by transform alone and settles on the stop it reached", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Harness />);
    const box = screen.getByRole("textbox", { name: "Message" });
    const before = document.documentElement.getAttribute("style");
    fireEvent.pointerDown(box, { pointerId: 2, button: 0, isPrimary: true, clientX: 100, clientY: 780, timeStamp: 0 });
    act(() => {
      fireEvent.pointerMove(window, { pointerId: 2, clientX: 100, clientY: 770, timeStamp: 100 });
    });
    act(() => {
      fireEvent.pointerMove(window, { pointerId: 2, clientX: 100, clientY: 480, timeStamp: 400 });
    });
    expect(drawer().hasAttribute("data-dragging")).toBe(true);
    expect(drawer().style.transform).toBe("translate3d(0px, -300px, 0px)");
    expect(document.documentElement.getAttribute("style")).toBe(before);
    act(() => {
      fireEvent.pointerMove(window, { pointerId: 2, clientX: 100, clientY: 60, timeStamp: 900 });
    });
    act(() => {
      fireEvent.pointerUp(window, { pointerId: 2, clientX: 100, clientY: 60, timeStamp: 1400 });
    });
    expect(drawer().getAttribute("data-snap")).toBe("full");
    expect(drawer().hasAttribute("data-dragging")).toBe(false);
    expect(drawer().style.transform).toBe("");
  });

  it("leaves a mouse drag over the text field to the text selection", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Harness />);
    const box = screen.getByRole("textbox", { name: "Message" });
    fireEvent.pointerDown(box, { pointerId: 5, pointerType: "mouse", button: 0, isPrimary: true, clientX: 100, clientY: 780, timeStamp: 0 });
    act(() => {
      fireEvent.pointerMove(window, { pointerId: 5, clientX: 100, clientY: 700, timeStamp: 100 });
    });
    expect(drawer().hasAttribute("data-dragging")).toBe(false);
  });

  it("waits out a touch slop of 10 px before it takes the drag", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Harness />);
    const box = screen.getByRole("textbox", { name: "Message" });
    fireEvent.pointerDown(box, { pointerId: 6, pointerType: "touch", button: 0, isPrimary: true, clientX: 100, clientY: 780, timeStamp: 0 });
    act(() => {
      fireEvent.pointerMove(window, { pointerId: 6, clientX: 100, clientY: 771, timeStamp: 30 });
    });
    expect(drawer().hasAttribute("data-dragging")).toBe(false);
    act(() => {
      fireEvent.pointerMove(window, { pointerId: 6, clientX: 100, clientY: 765, timeStamp: 60 });
    });
    expect(drawer().hasAttribute("data-dragging")).toBe(true);
  });

  it("waits out the same 10 px slop on the list, so a tap that rolls a little stays a tap", async () => {
    await new Promise((r) => setTimeout(r, 0));
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Open controls" }));
    const list = document.querySelector<HTMLElement>(".zr-pit-body")!;
    const at = (y: number) => ({ touches: [{ clientX: 100, clientY: y }] });
    fireEvent.touchStart(list, at(500));
    act(() => {
      fireEvent.touchMove(list, at(508));
    });
    expect(drawer().hasAttribute("data-dragging")).toBe(false);
    act(() => {
      fireEvent.touchMove(list, at(512));
    });
    expect(drawer().hasAttribute("data-dragging")).toBe(true);
    fireEvent.touchEnd(list, { touches: [] });
  });

  it("leaves a sideways swipe on the head alone", () => {
    render(<Harness />);
    const box = screen.getByRole("textbox", { name: "Message" });
    fireEvent.pointerDown(box, { pointerId: 3, button: 0, isPrimary: true, clientX: 100, clientY: 780, timeStamp: 0 });
    act(() => {
      fireEvent.pointerMove(window, { pointerId: 3, clientX: 160, clientY: 775, timeStamp: 50 });
    });
    expect(drawer().hasAttribute("data-dragging")).toBe(false);
    expect(drawer().style.transform).toBe("");
  });

  it("gives a plain drawer a knob and nothing else", () => {
    render(<Harness head={false} />);
    expect(drawer().querySelector(".zr-pit-head")).toBeNull();
    expect(drawer().querySelector(".zr-pit-knob-bar")).toBeTruthy();
    expect(glyphs.fork).toBe("⑂");
  });
});
