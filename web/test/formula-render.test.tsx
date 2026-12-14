import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ProseView } from "zanni-react";
import rows from "./fixtures/formula-render.json";

afterEach(cleanup);
for (const row of rows) {
  it(row.name, () => {
    const { container } = render(<ProseView item={{ key: row.name, kind: "prose", node: 0,
      text: row.source, settled: true }} turn={1} speaking={false} spokenChars={undefined} />);
    expect(container.querySelectorAll("math")).toHaveLength(row.math);
    expect(container.querySelectorAll(".nodi-math-scroll")).toHaveLength(row.display);
    expect(container.querySelectorAll("script, [style], a[href^='javascript:']")).toHaveLength(0);
    if ("box" in row) expect(container.querySelector("menclose[notation='box']")).not.toBeNull();
    expect(row.source).toBe(rows.find(r => r.name === row.name)!.source);
  });
}
