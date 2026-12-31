import { describe, expect, it } from "vitest";
import { spokenLanguage } from "zanni-react/speech";

describe("the language the recogniser is asked for always has a region, a bare tongue is refused", () => {
  it.each([
    ["en", [], "en-US"],
    ["en", ["en", "en-GB", "de-DE"], "en-GB"],
    ["en", ["de-DE", "en"], "en-US"],
    ["en-GB", ["en-US"], "en-GB"],
    ["it", [], "it-IT"],
    ["pt", [], "pt-BR"],
    ["zh-Hans-CN", [], "zh-CN"],
    ["zh", [], "zh-CN"],
    ["es-419", [], "es-ES"],
    ["en-us", [], "en-US"],
    ["", [], "en-US"],
    ["x-bad", [], "en-US"],
    ["not a tag", ["en-GB"], "en-US"],
  ])("%s of %s is %s", (first, all, asked) => expect(spokenLanguage(first, all)).toBe(asked));
});
