import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { zanniModules } from "./vite.zanni-modules";

const TREE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'";

const strictPolicy: Plugin = {
  name: "tree-strict-policy",
  apply: "build",
  transformIndexHtml: (html) => html.replace('<meta charset="utf-8">', (m) => `${m}\n<meta http-equiv="Content-Security-Policy" content="${TREE_CSP}">`),
};

const nodeOnly = resolve(import.meta.dirname, "src/tree/node-only.ts");

export default defineConfig({
  root: resolve(import.meta.dirname, "tree"),
  resolve: { alias: { "node:fs": nodeOnly, "node:path": nodeOnly, "node:util": nodeOnly } },
  base: "./",
  plugins: [strictPolicy, zanniModules(new Set([resolve(import.meta.dirname, "../examples/aria-mock.js")]))],
  build: {
    outDir: resolve(import.meta.dirname, "dist-tree"),
    emptyOutDir: true,
    sourcemap: false,
    assetsInlineLimit: 0,
    cssCodeSplit: false,
    modulePreload: { polyfill: false },
  },
});
