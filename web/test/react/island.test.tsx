import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ActionBar, Button, Fold, LatestPill } from "zanni-react";

describe("the small parts", () => {
  it("LatestPill clicks", () => {
    const go = vi.fn();
    render(<LatestPill onClick={go} />);
    fireEvent.click(screen.getByRole("button", { name: "Latest" }));
    expect(go).toHaveBeenCalled();
  });

  it("Fold is a closed details with a caret summary; ActionBar holds its buttons", () => {
    render(
      <>
        <Fold summary="Thinking" className="mine">
          hmm
        </Fold>
        <ActionBar>
          <Button>Play</Button>
        </ActionBar>
      </>,
    );
    const d = document.querySelector("details")!;
    expect(d.open).toBe(false);
    expect(d.className).toContain("mine");
    expect(d.querySelector("summary .nodi-caret")).toBeTruthy();
    expect(document.querySelector(".zr-actionbar button")!.textContent).toBe("Play");
  });
});
