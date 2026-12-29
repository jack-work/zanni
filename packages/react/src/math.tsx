import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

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

export function mathLoadState(): "idle" | "loading" | "ready" {
  return katex !== null ? "ready" : loading !== null ? "loading" : "idle";
}

export const MATH_LIMITS = {
  chars: 4096, commands: 512, depth: 48, cells: 1024, output: 100_000, expansions: 2048,
} as const;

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

export function katexOptions(display: boolean) {
  return {
    displayMode: display,
    output: "mathml",
    throwOnError: true,
    trust: false,
    strict: "error",
    macros: {},
    globalGroup: false,
    maxExpand: MATH_LIMITS.expansions,
    maxSize: 20,
  };
}

const LARGE_OPERATOR = /<mo>([\u2211\u220f\u2210\u222b-\u2233\u22c0-\u22c3\u2a00-\u2a0c])<\/mo>/g;

export function renderMath(text: string, display: boolean): string | null {
  if (katex === null || mathRefusal(text) !== null) return null;
  try {
    const out = katex.renderToString(text, katexOptions(display));
    if (out.length > MATH_LIMITS.output) return null;
    return out
      .replace(/<menclose\b/g, "<mrow")
      .replace(/<\/menclose>/g, "</mrow>")
      .replace(LARGE_OPERATOR, '<mo class="nodi-math-op">$1</mo>');
  } catch {
    return null;
  }
}

export const MathFormula = memo(function MathFormula({ text, display = false }: { text: string; display?: boolean }) {
  const [ready, setReady] = useState(katex !== null);
  const [failed, setFailed] = useState(false);
  const wanted = mathRefusal(text) === null;
  useEffect(() => {
    if (ready || !wanted) return;
    let live = true;
    void loadMath().then(() => live && setReady(true), () => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [ready, wanted]);
  const html = useMemo(() => (ready ? renderMath(text, display) : null), [ready, text, display]);
  const box = useRef<HTMLSpanElement>(null);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || display || html === null) return;
    const measure = () => setWide(el.scrollWidth > el.clientWidth + 1);
    measure();
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    fonts?.addEventListener("loadingdone", measure);
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    watch?.observe(el);
    if (el.firstElementChild) watch?.observe(el.firstElementChild);
    return () => {
      watch?.disconnect();
      fonts?.removeEventListener("loadingdone", measure);
    };
  }, [display, html]);
  const className = display ? "nodi-math nodi-math-display" : "nodi-math";
  const scrollable = wide && !display ? { tabIndex: 0, role: "group", "aria-label": "Formula, scrolls sideways" } : {};
  if (html !== null) return <span ref={box} className={className} {...scrollable} dangerouslySetInnerHTML={{ __html: html }} />;
  const pending = wanted && !ready && !failed ? " nodi-math-pending" : "";
  return (
    <span className={className + " nodi-math-source" + pending}>
      {display ? "\\[" : "\\("}{text}{display ? "\\]" : "\\)"}
    </span>
  );
});
