import type { Plugin } from "vite";

const CHARSET = '<meta charset="utf-8">';

export function strictPolicy(sources: readonly string[]): Plugin {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${sources.join("; ")}">`;
  return {
    name: "strict-policy",
    apply: "build",
    transformIndexHtml: (html) => html.replace(CHARSET, `${CHARSET}\n${meta}`),
  };
}
