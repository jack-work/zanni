import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Button, Pit, Sheet, type PitSnap } from "zanni-react";

function Stacked({ sheet = true }: { sheet?: boolean }) {
  const [snap, setSnap] = useState<PitSnap>("half");
  const [open, setOpen] = useState(sheet);
  return (
    <>
      <Pit snap={snap} onSnapChange={setSnap} label="Controls" docked={false} head={<textarea aria-label="Message" onKeyDown={(e) => e.key === "Escape" && e.preventDefault()} />}>
        <Button>Inside</Button>
      </Pit>
      <Sheet open={open} onClose={() => setOpen(false)} title="Commands" label="Commands">
        <Button>Last</Button>
      </Sheet>
    </>
  );
}

const pit = () => document.querySelector(".zr-pit")!.getAttribute("data-snap");

describe("stacked dialogs", () => {
  it("give Escape to the top layer only, one layer per press", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Stacked />);
    fireEvent.keyDown(screen.getByText("Last"), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Commands" })).toBeNull();
    expect(pit()).toBe("half");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(pit()).toBe("closed");
  });

  it("keep Tab in the top layer", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Stacked />);
    const last = screen.getByText("Last");
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    const sheet = screen.getByRole("dialog", { name: "Commands" });
    expect(document.activeElement).toBe(sheet.querySelector(".zr-sheet-head button"));
  });

  it("leave an Escape a control already handled", () => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    render(<Stacked sheet={false} />);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Message" }), { key: "Escape" });
    expect(pit()).toBe("half");
  });
});
