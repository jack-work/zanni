import { afterEach, describe, expect, it } from "vitest";
import { keepLook, kept, readKept, wearTheme } from "../src/look/pick";

const own = { theme: "registro", scheme: "dark" };

describe("the look a device keeps", () => {
  afterEach(() => {
    localStorage.clear();
    document.querySelectorAll("link").forEach((n) => n.remove());
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.scheme;
  });

  it.each([
    ["nothing kept", null, own],
    ["no JSON", "{", own],
    ["a bare word", '"tree"', own],
    ["an unknown theme", '{"theme":"plum","scheme":"light"}', { theme: "registro", scheme: "light" }],
    ["a prototype key", '{"theme":"constructor"}', own],
    ["an unknown scheme", '{"theme":"tree","scheme":"sepia"}', { theme: "tree", scheme: "dark" }],
    ["as the device", '{"theme":"band","scheme":"device"}', { theme: "band", scheme: "device" }],
  ])("%s", (_, raw, want) => {
    expect(readKept(raw)).toEqual(want);
  });

  it("is worn at once and read back", () => {
    keepLook({ theme: "registro", scheme: "light" });
    expect(document.documentElement.dataset.scheme).toBe("light");
    expect(kept()).toEqual({ theme: "registro", scheme: "light" });
  });

  it("leaves one sheet after every change, and none for fig's own theme", () => {
    const sheets = () => [...document.querySelectorAll<HTMLLinkElement>("link.fw-theme")];
    wearTheme("tree");
    sheets()[0]!.dispatchEvent(new Event("load"));
    expect(document.documentElement.dataset.theme).toBe("tree");
    wearTheme("band");
    expect(sheets()).toHaveLength(2);
    sheets()[1]!.dispatchEvent(new Event("load"));
    expect(sheets()).toHaveLength(1);
    expect(document.documentElement.dataset.theme).toBe("band");
    wearTheme("registro");
    expect(sheets()).toHaveLength(0);
    expect(document.documentElement.dataset.theme).toBe("registro");
  });

  it("keeps the old theme when the new sheet does not come", () => {
    document.documentElement.dataset.theme = "registro";
    wearTheme("tree");
    document.querySelector("link.fw-theme")!.dispatchEvent(new Event("error"));
    expect(document.querySelectorAll("link.fw-theme")).toHaveLength(0);
    expect(document.documentElement.dataset.theme).toBe("registro");
  });
});
