import { memo, useEffect, useMemo, useState } from "react";

type Katex = typeof import("./math-katex").default;
let katex: Katex | null = null;
let loading: Promise<Katex> | null = null;

export function loadMath(): Promise<Katex> {
  loading ??= import("./math-katex").then(
    (m) => (katex = m.default),
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

export const MATH_LIMITS = { chars: 4096, commands: 512, depth: 48, cells: 1024, output: 160_000 } as const;

const REFUSED = new RegExp("\\\\(?:" + [
  "def", "gdef", "edef", "xdef", "let", "futurelet", "global", "long",
  "newcommand", "renewcommand", "providecommand", "newenvironment", "renewenvironment",
  "DeclareMathOperator", "expandafter", "noexpand", "csname", "endcsname", "string", "char",
  "href", "url", "includegraphics", "html[A-Za-z]*",
].join("|") + ")(?![A-Za-z])");

export function mathRefusal(text: string): string | null {
  if (text.length > MATH_LIMITS.chars) return "too long";
  if (REFUSED.test(text)) return "macro, link or HTML command";
  if ((text.match(/\\[A-Za-z]+/g)?.length ?? 0) > MATH_LIMITS.commands) return "too many commands";
  if ((text.match(/&|\\\\/g)?.length ?? 0) > MATH_LIMITS.cells) return "too many cells";
  let depth = 0;
  for (const c of text) {
    if (c === "{") depth++;
    else if (c === "}") depth--;
    if (depth > MATH_LIMITS.depth) return "too deeply nested";
  }
  return null;
}

export function renderMath(text: string, display: boolean): string | null {
  if (katex === null || mathRefusal(text) !== null) return null;
  try {
    const out = katex.renderToString(text, {
      displayMode: display,
      output: "mathml",
      throwOnError: true,
      trust: false,
      strict: "error",
      macros: {},
      globalGroup: false,
      maxExpand: 200,
      maxSize: 20,
    });
    if (out.length > MATH_LIMITS.output) return null;
    return out.replace(/<menclose\b/g, "<mrow").replace(/<\/menclose>/g, "</mrow>");
  } catch {
    return null;
  }
}

export const MathFormula = memo(function MathFormula({ text, display = false }: { text: string; display?: boolean }) {
  const [ready, setReady] = useState(katex !== null);
  const wanted = mathRefusal(text) === null;
  useEffect(() => {
    if (ready || !wanted) return;
    let live = true;
    void loadMath().then(() => live && setReady(true), () => undefined);
    return () => {
      live = false;
    };
  }, [ready, wanted]);
  const html = useMemo(() => (ready ? renderMath(text, display) : null), [ready, text, display]);
  const className = display ? "nodi-math nodi-math-display" : "nodi-math";
  if (html === null) return <span className={className}>{display ? "\\[" : "\\("}{text}{display ? "\\]" : "\\)"}</span>;
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
});
