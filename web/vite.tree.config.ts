import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

const pkg = resolve(import.meta.dirname, "../packages/react/src");

const TREE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'";

const strictPolicy: Plugin = {
  name: "tree-strict-policy",
  apply: "build",
  transformIndexHtml: (html) => html.replace('<meta charset="utf-8">', (m) => `${m}\n<meta http-equiv="Content-Security-Policy" content="${TREE_CSP}">`),
};

export default defineConfig({
  root: resolve(import.meta.dirname, "tree"),
  base: "./",
  resolve: {
    alias: [{ find: /^zanni-react$/, replacement: resolve(pkg, "index.ts") }],
    dedupe: ["react", "react-dom", "jotai", "figaro-forms"],
  },
  plugins: [react(), strictPolicy],
  build: {
    outDir: resolve(import.meta.dirname, "dist-tree"),
    emptyOutDir: true,
    sourcemap: false,
    assetsInlineLimit: 0,
    cssCodeSplit: false,
    modulePreload: { polyfill: false },
  },
});
