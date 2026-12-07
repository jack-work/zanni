import { resolve } from "node:path";
import { mergeConfig, type Plugin } from "vite";
import order from "./vite.order.config";

const ASKS_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";

const strictPolicy: Plugin = {
  name: "asks-strict-policy",
  apply: "build",
  transformIndexHtml: (html) => html.replace('<meta charset="utf-8">', (m) => `${m}\n<meta http-equiv="Content-Security-Policy" content="${ASKS_CSP}">`),
};

export default mergeConfig(order, {
  root: resolve(import.meta.dirname, "asks"),
  build: { outDir: resolve(import.meta.dirname, "dist-asks") },
  plugins: [strictPolicy],
});
