import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Tree, type TreeNodeData } from "zanni-react";

const flat: TreeNodeData[] = Array.from({ length: 5000 }, (_, i) => ({ id: "k" + i, label: "k" + i, value: '"v' + i + '"' }));

const drawn = () => document.querySelectorAll(".zr-tree-row").length;

describe("Tree on a big form", () => {
  it("draws a window of a 5000-key flat form, not every row, and keeps the full height in two gaps", () => {
    const view = render(<Tree roots={flat} mark="⌖" autoFocus />);
    expect(drawn()).toBeGreaterThan(0);
    expect(drawn()).toBeLessThan(200);
    const gaps = [...view.container.querySelectorAll<HTMLElement>(".zr-tree-gap")];
    const gapRows = gaps.reduce((n, g) => n + parseFloat(g.style.height) / 28, 0);
    expect(Math.round(gapRows) + drawn()).toBe(5000);
  });

  it("End moves the cursor to the last key and draws it, so the active descendant exists", async () => {
    const view = render(<Tree roots={flat} mark="⌖" autoFocus />);
    const tree = view.container.querySelector<HTMLElement>("[role='tree']")!;
    fireEvent.keyDown(tree, { key: "End" });
    await waitFor(() => expect(view.container.querySelector("[data-id='k4999']")?.getAttribute("data-cursor")).toBe("true"));
    expect(document.getElementById(tree.getAttribute("aria-activedescendant")!)).not.toBeNull();
    expect(drawn()).toBeLessThan(200);
  });

  it("a find with thousands of hits draws a window of them", async () => {
    await import("../../../packages/react/src/tree-find");
    const view = render(<Tree roots={flat} mark="⌖" autoFocus />);
    await act(async () => {});
    fireEvent.keyDown(view.container.querySelector<HTMLElement>("[role='tree']")!, { key: "/" });
    const input = view.container.querySelector<HTMLInputElement>(".zr-tree-find input")!;
    fireEvent.change(input, { target: { value: "k" } });
    await waitFor(() => expect(document.querySelector(".zr-tree-find .zr-tree-tally")!.textContent).toMatch(/\/5000$/));
    expect(drawn()).toBeLessThan(200);
  });
});
