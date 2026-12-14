import { createRoot } from "react-dom/client";
import { ProseView } from "zanni-react";
import rows from "../test/fixtures/formula-render.json";

export function formulaDemo(host: HTMLElement) {
  createRoot(host).render(
    <main className="formula-demo">
      <h1>Formula rendering</h1>
      {rows.map((row, i) => <section key={row.name}>
        <h2>{row.name}</h2>
        <ProseView item={{ key: row.name, kind: "prose", node: i, text: row.source, settled: true }}
          turn={1} speaking={false} spokenChars={undefined} />
      </section>)}
    </main>,
  );
}
