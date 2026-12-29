import { resolve } from "node:path";
import { mergeConfig } from "vite";
import order from "./vite.order.config";
import { strictPolicy } from "./vite.strict-policy";
import { zanniModules } from "./vite.zanni-modules";

const voce = resolve(import.meta.dirname, "../assets/voce/voce.js");
const endpoint = process.env.SPEECH_ENDPOINT ?? "http://127.0.0.1:8099";

export default mergeConfig(order, {
  root: resolve(import.meta.dirname, "speech"),
  build: { outDir: resolve(import.meta.dirname, "dist-speech") },
  plugins: [zanniModules(new Set([voce])), strictPolicy([
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ])],
  server: {
    proxy: {
      "/audio": { target: endpoint, ws: true },
      "/stt": { target: endpoint, ws: true },
    },
  },
});
