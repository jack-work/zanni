import { describe, expect, it } from "vitest";
import { catalogOf, isWorn, modelFacts, providerStatus, wornOf } from "zanni-react/jotai";

const HOUR = 3_600_000;
const NOW = 1_900_000_000_000;

const catalog = {
  zeta: { ir: 3, refreshed_at: NOW - 6 * 60_000, models: { "nimbus-2": { name: "Nimbus 2", context: { default: 200000 } } } },
  acme: {
    ir: 3,
    refreshed_at: NOW - 17 * HOUR,
    attempted_at: NOW - 3 * 60_000,
    error: "acme: sign-in expired",
    models: {
      "quill-1": { name: "Quill 1", context: { default: 1000000, long: 2000000 }, max_output: 128000, max_prompt: 900000, images: true, reasoning: false, efforts: ["low", "high"], src: { context: "api", name: "api", images: "config" } },
      "old-quill": { name: "Old Quill", hidden: true },
      "plain-id": { name: "PLAIN-ID" },
    },
    upstreams: {
      relay: { models: { "quill-2": { name: "Quill 2" } }, upstreams: { deep: { models: { "quill-3": {} } } } },
    },
  },
  idle: { catalog_off: true },
  fresh: {},
  junk: "not an object",
};

describe("catalogOf reads the daemon's @models form as figaro models lists it", () => {
  const listed = catalogOf(catalog);

  it("lists providers by name, skipping values that are not providers", () => {
    expect(listed.map((p) => p.provider)).toEqual(["acme", "fresh", "idle", "zeta"]);
  });

  it("walks upstreams into slash ids, sorts them, and drops hidden entries", () => {
    expect(listed[0]!.models.map((m) => m.id)).toEqual(["plain-id", "quill-1", "relay/deep/quill-3", "relay/quill-2"]);
  });

  it("says when each provider was listed and when it last failed", () => {
    const by = (name: string) => listed.find((p) => p.provider === name)!;
    expect(providerStatus(by("acme"), NOW)).toBe("listed 17h ago; failed 3m ago");
    expect(by("acme").error).toBe("acme: sign-in expired");
    expect(providerStatus(by("zeta"), NOW)).toBe("listed 6m ago");
    expect(providerStatus(by("idle"), NOW)).toBe("catalog off");
    expect(providerStatus(by("fresh"), NOW)).toBe("not listed yet");
  });

  it("keeps the facts a row shows when opened", () => {
    const quill = listed[0]!.models.find((m) => m.id === "quill-1")!;
    expect(modelFacts(quill)).toEqual([
      ["Id", "quill-1"],
      ["Name", "Quill 1"],
      ["Context", "1.0m, long 2.0m"],
      ["Prompt", "900.0k"],
      ["Max out", "128.0k"],
      ["Images", "yes"],
      ["Reasoning", "no"],
      ["Efforts", "low, high"],
      ["Source", "api, config"],
    ]);
    const plain = listed[0]!.models.find((m) => m.id === "plain-id")!;
    expect(modelFacts(plain)).toEqual([["Id", "plain-id"]]);
  });

  it("reads nothing from a missing or broken form", () => {
    expect(catalogOf(undefined)).toEqual([]);
    expect(catalogOf([1, 2])).toEqual([]);
    expect(catalogOf({ acme: { models: { a: "x", b: null } } })[0]!.models).toEqual([]);
  });
});

describe("the worn model", () => {
  it("is the pair system.provider and system.model on the bound form", () => {
    const worn = wornOf({ system: { provider: "acme", model: "relay/quill-2" } });
    expect(isWorn(worn, "acme", "relay/quill-2")).toBe(true);
    expect(isWorn(worn, "zeta", "relay/quill-2")).toBe(false);
    expect(wornOf({})).toEqual({ provider: "", model: "" });
  });
});
