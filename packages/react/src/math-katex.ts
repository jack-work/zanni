import vendored from "../../../assets/katex/katex.js";

export interface MathRenderer {
  renderToString(source: string, options: Record<string, unknown>): string;
}

const katex: MathRenderer = vendored;
export default katex;
