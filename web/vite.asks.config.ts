import { resolve } from "node:path";
import { mergeConfig } from "vite";
import order from "./vite.order.config";
import { strictPolicy } from "./vite.strict-policy";

export default mergeConfig(order, {
  root: resolve(import.meta.dirname, "asks"),
  build: { outDir: resolve(import.meta.dirname, "dist-asks") },
  plugins: [strictPolicy([
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ])],
});
