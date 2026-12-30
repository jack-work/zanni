import { useEffect, useMemo, useState } from "react";
import type { Change, FileText, RepoCalls } from "./calls";
import { baseOf, headOf, isSpan, shortName } from "./address";
import { diffRows, linesOf, onlyNear } from "./lines";
import { saidOf } from "./repo-tree";

export type Asked<T> =
  | { readonly look: "asking" }
  | { readonly look: "failed"; readonly why: string }
  | { readonly look: "here"; readonly got: T };

const ASKING = { look: "asking" } as const;

export function useAsked<T>(key: string, ask: (() => Promise<T>) | undefined): Asked<T> {
  const [held, setHeld] = useState<{ key: string; is: Asked<T> }>({ key: "", is: ASKING });
  useEffect(() => {
    if (!ask) return;
    let here = true;
    const say = (is: Asked<T>) => here && setHeld({ key, is });
    ask().then(
      (got) => say({ look: "here", got }),
      (e: unknown) => say({ look: "failed", why: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      here = false;
    };
  }, [key]);
  return held.key === key ? held.is : ASKING;
}

const SHOWN = 1500;

function Unread({ is }: { is: Asked<unknown> }) {
  if (is.look === "failed") return <p role="status">{is.why}</p>;
  return <p role="status">Reading.</p>;
}

function Whole({ file }: { file: FileText }) {
  const count = useMemo(() => linesOf(file.text ?? "").length, [file]);
  if (file.text === undefined) return <p>{"A " + file.kind + " file, it is not shown here."}</p>;
  if (count === 0) return <p>An empty file.</p>;
  const numbers = Array.from({ length: count }, (_, i) => i + 1).join("\n");
  return (
    <>
      {file.truncated && <p>Too long to show whole: this is its beginning.</p>}
      <div className="rep-file">
        <pre aria-hidden="true">{numbers}</pre>
        <pre tabIndex={0}>{file.text}</pre>
      </div>
    </>
  );
}

function Sides({ before, after }: { before: string; after: string }) {
  const [whole, setWhole] = useState(false);
  const [all, setAll] = useState(false);
  const rows = useMemo(() => diffRows(before, after), [before, after]);
  const near = useMemo(() => (whole ? rows : onlyNear(rows)), [rows, whole]);
  const shown = all ? near : near.slice(0, SHOWN);
  if (before === after) return <p>Its text is the same.</p>;
  return (
    <>
      <div className="rep-diff" role="table" aria-label="What changed, line by line">
        {shown.map((r, i) => (
          <div key={i} role="row" data-kind={r.kind}>
            <span role="cell">{r.before}</span>
            <span role="cell">{r.after}</span>
            <code role="cell">{r.text}</code>
          </div>
        ))}
      </div>
      <p className="com-acts">
        {shown.length < near.length && (
          <button type="button" className="com-btn" onClick={() => setAll(true)}>
            {"Show the other " + (near.length - shown.length) + " lines"}
          </button>
        )}
        <button type="button" className="com-btn" onClick={() => setWhole(!whole)}>
          {whole ? "Only what changed" : "The whole file"}
        </button>
      </p>
    </>
  );
}

interface ReadingProps {
  readonly calls: RepoCalls;
  readonly id: string;
  readonly at: string;
  readonly path: string;
  readonly change: Change | undefined;
}

export function Reading({ calls, id, at, path, change }: ReadingProps) {
  const span = isSpan(at);
  const key = [id, at, path].join("\n");
  const sides = useAsked("diff " + key, () =>
    span ? calls.diff(id, at, path, change?.renamedFrom) : Promise.resolve(undefined),
  );
  const file = useAsked("file " + key, () =>
    span ? Promise.resolve(undefined) : calls.file(id, at, path),
  );
  const folder = path.slice(0, path.lastIndexOf("/") + 1);
  return (
    <div className="rep-reading">
      <h2>{path.slice(folder.length)}</h2>
      <p className="rep-where">
        {[folder || "at the top", change && saidOf(change).word].filter(Boolean).join(", ")}
        {change?.renamedFrom && ", was " + change.renamedFrom}
        {span && ", " + shortName(headOf(at)) + " against " + shortName(baseOf(at))}
      </p>
      {span ? (
        sides.look !== "here" ? (
          <Unread is={sides} />
        ) : sides.got?.binary ? (
          <p>A binary file, it is not shown here.</p>
        ) : (
          <Sides key={key} before={sides.got?.before ?? ""} after={sides.got?.after ?? ""} />
        )
      ) : file.look === "here" && file.got ? (
        <Whole file={file.got} />
      ) : (
        <Unread is={file} />
      )}
    </div>
  );
}
