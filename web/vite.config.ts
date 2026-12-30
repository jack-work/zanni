import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
import { webAppManifest } from "./vite.manifest";
import { zanniModules } from "./vite.zanni-modules";

const assets = resolve(import.meta.dirname, "../assets");
const pkg = resolve(import.meta.dirname, "../packages/react/src");
const endpoint = process.env.FIGCHAT_ENDPOINT ?? "http://127.0.0.1:8099";

export default defineConfig({
  base: "./",
  define: {
    __ZANNI_VERSION__: JSON.stringify(process.env.ZANNI_VERSION ?? "unknown"),
    __FIG_REV__: JSON.stringify(process.env.FIG_REV ?? "unknown"),
  },
  resolve: {
    alias: [
      { find: /^zanni-react\/jotai$/, replacement: resolve(pkg, "jotai.ts") },
      { find: /^zanni-react\/jotai\/(.+)$/, replacement: resolve(pkg, "jotai") + "/$1" },
      { find: /^zanni-react\/speech$/, replacement: resolve(pkg, "speech.ts") },
      ...(process.env.VITEST ? [] : [{ find: /^node:(fs|path|util)$/, replacement: resolve(import.meta.dirname, "src/tree/node-only.ts") }]),
      { find: /^zanni-react$/, replacement: resolve(pkg, "index.ts") },
    ],
    dedupe: ["react", "react-dom", "jotai", "figaro-forms"],
  },
  plugins: [zanniModules(new Set(["nodi/nodi.js", "albero/albero.js", "strati/strati.js", "voce/voce.js", "figchat/speech.js", "../examples/aria-mock.js"].map((f) => resolve(assets, f)))), react(), webAppManifest()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    assetsInlineLimit: 0,
    cssCodeSplit: true,
    modulePreload: { polyfill: false },
    rollupOptions: { treeshake: { moduleSideEffects: (id) => !/\/packages\/react\/src\/(tree|stage)[a-z-]*\.tsx?$|\/albero\/albero\.js$/.test(id) } },
  },
  server: {
    fs: { allow: [resolve(import.meta.dirname, "..")] },
    proxy: {
      "/rpc": { target: endpoint, ws: true },
      "/audio": { target: endpoint, ws: true },
      "/stt": { target: endpoint },
      "/notify": { target: endpoint },
    },
  },
  test: {
    environment: "jsdom",
    include: ["test/**/*.test.{ts,tsx}"],
    setupFiles: ["test/setup.ts"],
  },
});
