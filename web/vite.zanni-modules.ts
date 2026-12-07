import type { Plugin } from "vite";

export function zanniModules(files: ReadonlySet<string>): Plugin {
  return {
    name: "zanni-modules",
    enforce: "pre",
    transform(code, id) {
      if (!files.has(id.split("?")[0] ?? "")) return null;
      return { code: `var module = { exports: {} };\n${code}\nexport default module.exports;\n`, map: null };
    },
  };
}
