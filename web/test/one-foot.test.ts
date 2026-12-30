import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it.each(["stage.css", "tree-picture.css"])("%s leaves the lower edge of the phone to whoever stands lowest", (file) => {
  const css = readFileSync("../packages/react/src/" + file, "utf8");
  const owned = css.replaceAll("--zr-foot: env(safe-area-inset-bottom, 0px)", "").replaceAll("var(--zr-foot, env(safe-area-inset-bottom, 0px))", "");
  expect(owned).not.toContain("safe-area-inset-bottom");
  expect(css).toContain("--zr-foot");
});
