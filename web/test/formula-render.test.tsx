import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createStore, Provider } from "jotai";
import { useRef } from "react";
import { ProseView } from "zanni-react";
import { MessageTap } from "zanni-react/jotai/components/message-tap";
import rows from "./fixtures/formula-render.json";
import streams from "./fixtures/formula-stream.json";

afterEach(cleanup);
for (const row of rows) {
  it(row.name, () => {
    const { container } = render(<ProseView item={{ key: row.name, kind: "prose", node: 0,
      text: row.source, settled: true }} turn={1} speaking={false} spokenChars={undefined} />);
    expect(container.querySelectorAll("math")).toHaveLength(row.math);
    expect(container.querySelectorAll(".nodi-math-scroll")).toHaveLength(row.display);
    expect(container.querySelectorAll("script, [style], a[href^='javascript:']")).toHaveLength(0);
    if ("box" in row) expect(container.querySelector("mrow[notation='box']")).not.toBeNull();
    expect(row.source).toBe(rows.find(r => r.name === row.name)!.source);
  });
}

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
}
