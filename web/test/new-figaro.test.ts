import { createStore } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import { bootAtom, composerAtom, createFigaroAtom, draftAtom, landAtom, mintFigaroAtom, newFigaroAtom, newFigaroDraftAtom } from "zanni-react/jotai";
import { mockEndpoint, type MockCore } from "./mock";
import type { AriaClient } from "figaro-forms/aria";

let core: MockCore;
let client: AriaClient;

const attempts: string[] = [];

function endpoint(refuse?: { method: string; message: string }, landing = false) {
  attempts.length = 0;
  ({ core, client } = mockEndpoint(1, 3000, ["default"]));
  if (refuse) {
    const call = client.connection.call.bind(client.connection);
    (client.connection as { call: unknown }).call = (method: string, params: unknown) => (method === refuse.method ? (attempts.push(method), Promise.reject(new Error(refuse.message))) : call(method, params as never));
  }
  const store = createStore();
  store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "", landing });
  return store;
}

const created = () => core.calls.filter((c) => c.method === "figaro.create");

afterEach(() => {
  client?.close();
  window.location.hash = "";
});

describe("making a figaro from the sheet", () => {
  it("lands in the chat it made when figaro refuses the first message, with the words in its box and the reason, and makes no second one", async () => {
    const store = endpoint({ method: "figaro.qua", message: "gateway: HTTP 500" });
    window.location.hash = "#/";
    store.set(newFigaroDraftAtom, "hello");
    await store.set(createFigaroAtom, { text: "hello" });
    expect(window.location.hash).toMatch(/^#\/home\/[0-9a-f]{32}$/);
    const key = window.location.hash.slice(2);
    expect(store.get(draftAtom(key))).toBe("hello");
    expect(store.get(composerAtom(key)).note).toBe("Not sent: gateway: HTTP 500");
    expect(store.get(newFigaroAtom).open).toBe(false);
    expect(store.get(newFigaroDraftAtom)).toBe("");
    expect(created()).toHaveLength(1);
  });

  it("goes nowhere and says not created when the create itself fails", async () => {
    const store = endpoint({ method: "figaro.create", message: "rou2 acts for gluck and may name declared outfits only: \"x\" is not one (angelus.outfits lists them)" });
    window.location.hash = "#/";
    const done = await store.set(mintFigaroAtom, { outfits: ["x"], text: "hello" });
    expect(!done.ok && done.why).toBe("Not created: figaro has no outfit x.");
    expect(window.location.hash).toBe("#/");
  });
});

describe("the landing", () => {
  it("creates nothing when the route is no longer the bare root by the time the link is live", async () => {
    const store = endpoint(undefined, true);
    window.location.hash = "#/home/" + "c0ffee01".repeat(4);
    await store.set(landAtom);
    expect(created()).toEqual([]);
  });

  it("does not retry after an error that is not the outfit refusal", async () => {
    const store = endpoint({ method: "figaro.create", message: "timeout" }, true);
    window.location.hash = "";
    await store.set(landAtom);
    expect(attempts).toEqual(["figaro.create"]);
    expect(window.location.hash).toBe("");
  });
});
