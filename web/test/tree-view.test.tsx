import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TreeView, type TreeItem, type TreeSnapshot, type TreeSource } from "zanni-react";
import { FIRST_MS, STEP_MS, StorySource } from "../src/order/tree-story";

const item = (id: string, parent?: string, more: Partial<TreeItem> = {}): TreeItem => ({ id, title: "Piece " + id, state: { word: "new", tone: "idle" }, ...(parent && { parent }), ...more });

class Fake implements TreeSource {
  heard = new Set<() => void>();
  shot: TreeSnapshot;
  constructor(nodes: TreeItem[]) {
    this.shot = { nodes, standing: "live", left: 0 };
  }
  snapshot = () => this.shot;
  subscribe = (f: () => void) => (this.heard.add(f), () => void this.heard.delete(f));
  open() {}
  detail = () => ({ facts: [], sections: [] });
  give(nodes: TreeItem[]) {
    this.shot = { ...this.shot, nodes };
    act(() => this.heard.forEach((f) => f()));
  }
}

const rows = () => [...document.querySelectorAll<HTMLElement>(".zr-tree-row")];
const ids = () => rows().map((r) => r.dataset.id);
const row = (id: string) => rows().find((r) => r.dataset.id === id)!;
const draw = (source: TreeSource, node?: string, onNode = vi.fn()) => (render(<TreeView source={source} node={node} onNode={onNode} label="test" />), onNode);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the tree view", () => {
  it("keeps what is folded and what is chosen when a change comes", () => {
    const base = [item("a"), item("b", "a"), item("c", "b"), item("d", "a")];
    const source = new Fake(base);
    draw(source, "d");
    fireEvent.click(row("b").querySelector(".zr-ti-fold")!);
    expect(ids()).toEqual(["a", "b", "d"]);
    source.give([item("a"), item("x", "a"), ...base.slice(1)]);
    expect(ids()).toEqual(["a", "x", "b", "d"]);
    expect(row("d").dataset.picked).toBe("");
    expect(row("x").dataset.fresh).toBe("new");
  });

  it("starts with the levels that fit, and new rows do not fold it later", () => {
    const wide = (n: number) => [item("a"), item("b", "a"), ...Array.from({ length: n }, (_, i) => item("k" + i, "b"))];
    const source = new Fake(wide(5));
    draw(source);
    expect(rows()).toHaveLength(7);
    source.give(wide(90));
    expect(rows()).toHaveLength(92);
    cleanup();
    draw(new Fake(wide(90)));
    expect(ids()).toEqual(["a", "b"]);
  });

  it("gives an issue's links to tap, each with the host it leads to", () => {
    const source = new Fake([item("a")]);
    source.detail = () => ({ text: "It asks.\nOnce: https://requests.test/sign?id=r-1", facts: [], sections: [] });
    draw(source, "a");
    const link = screen.getByRole("link", { name: /^Once/ });
    expect(link.getAttribute("href")).toBe("https://requests.test/sign?id=r-1");
    expect(link.textContent).toBe("Once requests.test");
    expect(document.querySelector(".zr-td-text")!.textContent).toBe("It asks.\nOnce requests.test");
  });

  it("marks what changed for a moment only", () => {
    const source = new Fake([item("a"), item("b", "a")]);
    draw(source);
    source.give([item("a"), item("b", "a", { state: { word: "claimed", tone: "active" } })]);
    expect([row("a").dataset.fresh, row("b").dataset.fresh]).toEqual([undefined, "changed"]);
    act(() => void vi.advanceTimersByTime(3000));
    expect(row("b").dataset.fresh).toBeUndefined();
  });

  it("changes nothing while a finger is down on it", () => {
    const source = new Fake([item("a"), item("b", "a")]);
    draw(source);
    fireEvent.pointerDown(row("b"));
    source.give([item("a"), item("x", "a"), item("b", "a")]);
    act(() => void vi.advanceTimersByTime(600));
    expect(ids()).toEqual(["a", "b"]);
    fireEvent.pointerUp(row("b"));
    act(() => void vi.advanceTimersByTime(600));
    expect(ids()).toEqual(["a", "x", "b"]);
  });

  it("shows a title with HTML in it as text", () => {
    draw(new Fake([item("a", undefined, { title: "<img src=x onerror=alert(1)>" })]), "a");
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getAllByText("<img src=x onerror=alert(1)>").length).toBeGreaterThan(1);
  });

  it("draws every node of a source that hands it a ring", () => {
    draw(new Fake([item("a"), item("b", "c"), item("c", "b")]));
    expect(ids().sort()).toEqual(["a", "b", "c"]);
  });
});

describe("the made-up mill", () => {
  const STONES = "c0de000000c2";

  it("grows three pieces at once under the one that is chosen, in its place", () => {
    const source = new StorySource();
    draw(source, STONES);
    const place = ids().indexOf(STONES);
    act(() => void vi.advanceTimersByTime(FIRST_MS));
    act(() => void vi.advanceTimersByTime(STEP_MS));
    expect(source.state().step).toBe(2);
    expect(ids().indexOf(STONES)).toBe(place);
    expect(row(STONES).dataset.picked).toBe("");
    expect(rows().filter((r) => r.dataset.fresh === "new")).toHaveLength(3);
  });

  it("stands still when paused", () => {
    const source = new StorySource();
    draw(source);
    act(() => source.play(false));
    act(() => void vi.advanceTimersByTime(60_000));
    expect(source.state().step).toBe(0);
  });
});
