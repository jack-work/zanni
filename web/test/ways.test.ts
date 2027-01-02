import { describe, expect, it } from "vitest";
import { waysIn } from "../../packages/react/src/lib/ways";

const A = "https://requests.test/sign?id=r-1&kind=once";

describe("links in a question's text", () => {
  it("makes a labelled line one way, and shows its host", () => {
    expect(waysIn("It asks.\nOnce: " + A + "\nNo.")).toEqual([
      { text: "It asks.\n" },
      { label: "Once", href: A, host: "requests.test" },
      { text: "\nNo." },
    ]);
  });
  it("links a bare address inside a sentence, without the full stop", () => {
    expect(waysIn("See https://keel.test/a.")).toEqual([
      { text: "See " },
      { label: "", href: "https://keel.test/a", host: "keel.test" },
      { text: "." },
    ]);
  });
  it.each([
    ["a full stop", "Once: https://host.test/page.", "https://host.test/page", "."],
    ["a stop and a bracket", "Once: https://host.test/page).", "https://host.test/page", ")."],
    ["a comma", "Once: https://host.test/page?a=1,", "https://host.test/page?a=1", ","],
    ["a bracket of its own", "Once: https://host.test/a_(b)", "https://host.test/a_(b)", ""],
    ["a slash", "Once: HTTPS://host.test/a/", "https://host.test/a/", ""],
  ])("leaves %s behind an address that ends its line outside", (_name, text, href, rest) => {
    const way = { label: "Once", href, host: "host.test" };
    expect(waysIn(text)).toEqual(rest ? [way, { text: rest }] : [way]);
    expect(waysIn(text.slice("Once: ".length))[0]).toEqual({ ...way, label: "" });
  });
  it.each([
    ["nothing to link", "Keep it or sell it?\n  two spaces stay"],
    ["another scheme", "Once: javascript:alert(1)"],
    ["no encryption", "Once: http://requests.test/"],
    ["a name before the host", "Once: https://requests.test@evil.test/"],
    ["a name before the host, with a stop", "Once: https://requests.test@evil.test/."],
    ["no host", "Once: https://."],
  ])("leaves %s as text", (_name, text) => {
    expect(waysIn(text)).toEqual([{ text }]);
  });
});
