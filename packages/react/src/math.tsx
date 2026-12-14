import { memo, useMemo } from "react";
import katex from "../../../assets/katex/katex.js";
import "../../../assets/katex/katex.css";

export const MathFormula = memo(function MathFormula({ text, display = false }: { text: string; display?: boolean }) {
  const html = useMemo(() => {
    if (text.length > 16384 || /\\(?:href|url|html\w*|includegraphics)\b/.test(text)) return null;
    try {
      return katex.renderToString(text, {
        displayMode: display,
        output: "mathml",
        throwOnError: true,
        trust: false,
        strict: "error",
        maxExpand: 200,
        maxSize: 20,
      }).replace(/<menclose\b/g, "<mrow").replace(/<\/menclose>/g, "</mrow>");
    } catch {
      return null;
    }
  }, [text, display]);
  const className = display ? "nodi-math nodi-math-display" : "nodi-math";
  if (html === null) return <span className={className}>{display ? "\\[" : "\\("}{text}{display ? "\\]" : "\\)"}</span>;
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
});
