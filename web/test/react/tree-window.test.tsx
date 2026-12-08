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

  it("a windowed row says its place among its siblings, since the others are not in the page", async () => {
    const view = render(<Tree roots={flat} mark="⌖" autoFocus />);
    fireEvent.keyDown(view.container.querySelector<HTMLElement>("[role='tree']")!, { key: "End" });
    const last = await waitFor(() => view.container.querySelector("[data-id='k4999']")!);
    expect(last.getAttribute("aria-setsize")).toBe("5000");
    expect(last.getAttribute("aria-posinset")).toBe("5000");
    const pairs: TreeNodeData[] = Array.from({ length: 500 }, (_, i) => ({ id: "p" + i, label: "p" + i, children: [{ id: "p" + i + ".c", label: "c", value: '"x"' }] }));
    view.rerender(<Tree roots={pairs} mark="⌖" current="p7" defaultOpen={() => true} autoFocus />);
    const kid = await waitFor(() => view.container.querySelector("[data-id='p7.c']")!);
    expect([kid.getAttribute("aria-setsize"), kid.getAttribute("aria-posinset")]).toEqual(["1", "1"]);
    const p7 = view.container.querySelector("[data-id='p7']")!;
    expect([p7.getAttribute("aria-setsize"), p7.getAttribute("aria-posinset")]).toEqual(["500", "8"]);
  });

  it("End moves the cursor to the last key and draws it, so the active descendant exists", async () => {
    const view = render(<Tree roots={flat} mark="⌖" autoFocus />);
    const tree = view.container.querySelector<HTMLElement>("[role='tree']")!;
    fireEvent.keyDown(tree, { key: "End" });
    await waitFor(() => expect(view.container.querySelector("[data-id='k4999']")?.getAttribute("data-cursor")).toBe("true"));
    expect(document.getElementById(tree.getAttribute("aria-activedescendant")!)).not.toBeNull();
    expect(drawn()).toBeLessThan(200);
  });

  it("zR opens every branch and the cursor row, moved down by the opened children, is drawn", async () => {
    const pairs: TreeNodeData[] = Array.from({ length: 500 }, (_, i) => ({ id: "p" + i, label: "p" + i, children: [{ id: "p" + i + ".c", label: "c", value: '"x"' }] }));
    const view = render(<Tree roots={pairs} mark="⌖" current="p60" autoFocus />);
    const tree = view.container.querySelector<HTMLElement>("[role='tree']")!;
    await waitFor(() => expect(view.container.querySelector("[data-id='p60']")?.getAttribute("data-cursor")).toBe("true"));
    fireEvent.keyDown(tree, { key: "z" });
    fireEvent.keyDown(tree, { key: "R" });
    await waitFor(() => expect(view.container.querySelector("[data-id='p60']")?.getAttribute("data-cursor")).toBe("true"));
    expect(view.container.querySelector("[data-id='p59.c']")).not.toBeNull();
    expect(document.getElementById(tree.getAttribute("aria-activedescendant")!)).not.toBeNull();
  });

  it("zM closes every branch and the cursor row, moved up by the closed children, is drawn", async () => {
    const pairs: TreeNodeData[] = Array.from({ length: 500 }, (_, i) => ({ id: "p" + i, label: "p" + i, children: [{ id: "p" + i + ".c", label: "c", value: '"x"' }] }));
    const view = render(<Tree roots={pairs} mark="⌖" current="p300" defaultOpen={() => true} autoFocus />);
    const tree = view.container.querySelector<HTMLElement>("[role='tree']")!;
    await waitFor(() => expect(view.container.querySelector("[data-id='p300']")?.getAttribute("data-cursor")).toBe("true"));
    fireEvent.keyDown(tree, { key: "z" });
    fireEvent.keyDown(tree, { key: "M" });
    await waitFor(() => expect(view.container.querySelector("[data-id='p299.c']")).toBeNull());
    await waitFor(() => expect(view.container.querySelector("[data-id='p300']")?.getAttribute("data-cursor")).toBe("true"));
    expect(document.getElementById(tree.getAttribute("aria-activedescendant")!)).not.toBeNull();
  });

  it("Enter on a find hit far down a big form keeps the cursor there and draws its row", async () => {
    await import("../../../packages/react/src/tree-find");
    const zebras = flat.map((n, i) => (i === 10 || i === 2000 || i === 3999 ? { ...n, value: '"zebra ' + i + '"' } : n));
    const view = render(<Tree roots={zebras} mark="⌖" autoFocus />);
    await act(async () => {});
    const tree = view.container.querySelector<HTMLElement>("[role='tree']")!;
    fireEvent.keyDown(tree, { key: "/" });
    const input = view.container.querySelector<HTMLInputElement>(".zr-tree-find input")!;
    fireEvent.change(input, { target: { value: "zebra" } });
    await waitFor(() => expect(document.querySelector(".zr-tree-find .zr-tree-tally")!.textContent).toMatch(/\/3$/));
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    await waitFor(() => expect(view.container.querySelector("[data-id='k3999']")?.getAttribute("data-cursor")).toBe("true"));
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(view.container.querySelector(".zr-tree-find")).toBeNull());
    await waitFor(() => expect(view.container.querySelector("[data-id='k3999']")?.getAttribute("data-cursor")).toBe("true"));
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
