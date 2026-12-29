import { createStore } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AriaClient } from "figaro-forms/aria";
import { connectionLinkAtom } from "zanni-react/jotai";
import { mock } from "./mock";

let client: AriaClient;

afterEach(() => client?.close());

function gatedEndpoint() {
  const core = mock.create({ step: 1, pageBytes: 3000 });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  client = new AriaClient({ dial: async (events) => (await gate, core.dial(events)), pageBytes: 24000 });
  const opened = new Promise<void>((resolve) => {
    const off = client.connection.onState((s) => s === "open" && (off(), resolve()));
  });
  return { release, opened };
}

describe("the connection link", () => {
  it("reads live when the socket opened after the atom was first read and before it was mounted", async () => {
    const { release, opened } = gatedEndpoint();
    const store = createStore();
    const link = connectionLinkAtom(client);
    expect(store.get(link)).toBe("connecting");
    release();
    await opened;
    const off = store.sub(link, () => {});
    expect(store.get(link)).toBe("live");
    off();
  });

  it("follows the socket once mounted", async () => {
    const { release, opened } = gatedEndpoint();
    const store = createStore();
    const link = connectionLinkAtom(client);
    const seen: string[] = [];
    const off = store.sub(link, () => seen.push(store.get(link)));
    release();
    await opened;
    expect(store.get(link)).toBe("live");
    expect(seen).toContain("live");
    off();
  });
});

function stormEndpoint(sessionRefused: () => Promise<boolean>) {
  const core = mock.create({ step: 1, pageBytes: 3000 });
  client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 5, retryMaxMs: 10, sessionRefused });
  return core;
}

const opened = () =>
  new Promise<void>((resolve) => {
    if (client.connection.state === "open") return resolve();
    const off = client.connection.onState((s) => s === "open" && (off(), resolve()));
  });

async function storm(core: { drop(): number }, sockets: number) {
  for (let i = 0; i < sockets; i++) {
    await opened();
    core.drop();
    await new Promise((r) => setTimeout(r, 1));
  }
}

describe("the connection link through a close storm", () => {
  it("reads reconnecting while the storm blows and the session holds, then live", async () => {
    const core = stormEndpoint(async () => false);
    const store = createStore();
    const link = connectionLinkAtom(client);
    const seen: string[] = [];
    const off = store.sub(link, () => seen.push(store.get(link)));
    await storm(core, 7);
    await opened();
    expect(seen).toContain("reconnecting");
    expect(seen).not.toContain("signedout");
    expect(store.get(link)).toBe("live");
    off();
  });

  it("reads signedout only when the probe after the storm finds the session refused", async () => {
    const core = stormEndpoint(async () => true);
    const store = createStore();
    const link = connectionLinkAtom(client);
    const off = store.sub(link, () => {});
    await storm(core, 5);
    await vi.waitFor(() => expect(store.get(link)).toBe("signedout"));
    off();
  });
});
