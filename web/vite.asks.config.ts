import { resolve } from "node:path";
import { mergeConfig } from "vite";
import order from "./vite.order.config";

export default mergeConfig(order, {
  root: resolve(import.meta.dirname, "asks"),
  build: { outDir: resolve(import.meta.dirname, "dist-asks") },
});
