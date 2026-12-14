import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { createStore, Provider } from "jotai";
import { useRef } from "react";
import { ProseView } from "zanni-react";
import { MessageTap } from "zanni-react/jotai/components/message-tap";
import katex from "../../assets/katex/katex.js";
import { MATH_LIMITS, loadMath, mathRefusal } from "../../packages/react/src/math";
import rows from "./fixtures/formula-render.json";
import streams from "./fixtures/formula-stream.json";

beforeAll(() => loadMath());
afterEach(cleanup);
for (const row of rows) {
  it(row.name, () => {
    const renders = vi.spyOn(katex, "renderToString");
    const { container } = render(<ProseView item={{ key: row.name, kind: "prose", node: 0,
      text: row.source, settled: true }} turn={1} speaking={false} spokenChars={undefined} />);
    const rendered = renders.mock.calls.length;
    renders.mockRestore();
    expect(container.querySelectorAll("math")).toHaveLength(row.math);
    expect(container.querySelectorAll(".nodi-math-scroll")).toHaveLength(row.display);
    expect(container.querySelectorAll("script, [style], a[href^='javascript:']")).toHaveLength(0);
    if ("box" in row) expect(container.querySelector("mrow[notation='box']")).not.toBeNull();
    if ("refused" in row) {
      const inner = /\\[[(]([\s\S]*)\\[\])]/.exec(row.source)![1]!;
      expect(mathRefusal(inner)).toBe(row.refused);
      expect(rendered).toBe(0);
      expect(container.textContent).toContain(inner.trim());
    }
  });
}

it("the refused macro row would otherwise build a large tree", () => {
  const row = rows.find(r => r.name === "expanding user macro is refused before render")!;
  const inner = /\\\[([\s\S]*)\\\]/.exec(row.source)![1]!;
  const raw = katex.renderToString(inner, { displayMode: true, output: "mathml", maxExpand: 200 });
  expect(raw.length).toBeGreaterThan(MATH_LIMITS.output);
});

function CopyFormula({ source }: { source: string }) {
  const host = useRef<HTMLElement | null>(null);
  const list = useRef<HTMLOListElement | null>(null);
  return <Provider store={createStore()}><main ref={host}><ol ref={list}>
    <li className="nodi-turn" data-turn="1" data-state="done">
      <ProseView item={{ key: "formula", kind: "prose", node: 0, text: source, settled: true }}
        turn={1} speaking={false} spokenChars={undefined} />
    </li>
  </ol><MessageTap listRef={list} hostRef={host} sourceOf={() => source} /></main></Provider>;
}

for (const row of rows) {
  it(`copies exact source bytes: ${row.name}`, async () => {
    const write = vi.fn((_text: string) => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: write } });
    const { container } = render(<CopyFormula source={row.source} />);
    const message = container.querySelector<HTMLElement>(".nodi-prose")!;
    fireEvent.keyDown(message, { key: "Enter" });
    fireEvent.click(container.querySelector("[data-action=copy]")!);
    expect(write).toHaveBeenCalledWith(row.source);
    expect(new TextEncoder().encode(write.mock.calls[0]?.[0])).toEqual(new TextEncoder().encode(row.source));
  });
}

for (const row of streams) {
  it(row.name, () => {
    const view = (text: string, settled: boolean) => <ProseView item={{ key: row.name,
      kind: "prose", node: 0, text, settled }} turn={1} speaking={false} spokenChars={undefined} />;
    const { container, rerender } = render(view(row.steps[0]!, false));
    const heading = container.querySelector("h3");
    row.steps.forEach((text, i) => {
      rerender(view(text, false));
      expect(container.querySelectorAll("math")).toHaveLength(row.math[i]!);
      expect(container.querySelector("h3")).toBe(heading);
    });
    const source = row.steps.at(-1)!;
    rerender(view(source, true));
    const final = container.innerHTML;
    cleanup();
    expect(render(view(source, true)).container.innerHTML).toBe(final);
  });
  it(`${row.name}, replayed three characters at a time`, () => {
    const view = (text: string, settled: boolean) => <ProseView item={{ key: row.name,
      kind: "prose", node: 0, text, settled }} turn={1} speaking={false} spokenChars={undefined} />;
    const source = row.steps.at(-1)!;
    const { container, rerender } = render(view("", false));
    for (let k = 0; k <= source.length; k += 3) rerender(view(source.slice(0, k), false));
    rerender(view(source, true));
    const final = container.innerHTML;
    cleanup();
    expect(render(view(source, true)).container.innerHTML).toBe(final);
  });
}

it("a formula shows its source until the renderer has loaded, then renders in place", async () => {
  vi.resetModules();
  const fresh = await import("../../packages/react/src/math");
  const { container } = render(<fresh.MathFormula text={"\\frac{u}{v}"} />);
  expect(container.querySelector("math")).toBeNull();
  expect(container.textContent).toBe("\\(\\frac{u}{v}\\)");
  expect(await findMath(container)).not.toBeNull();
});

async function findMath(container: HTMLElement) {
  for (let i = 0; i < 50 && !container.querySelector("math"); i++) await act(() => new Promise((r) => setTimeout(r, 10)));
  return container.querySelector("math");
}
