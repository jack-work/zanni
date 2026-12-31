import { createServer, type Server, type Socket } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webSocketDial, type Dial } from "figaro-forms";
import { AriaClient } from "figaro-forms/aria";
import { PatientSocket, hurryWhenBack } from "../src/line";
import { mock } from "./mock";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let leave = () => {};

afterEach(() => {
  leave();
  vi.useRealTimers();
});

describe("a dial that nobody answers", () => {
  let silent: Server;
  let url: string;
  const taken: Socket[] = [];

  beforeEach(async () => {
    silent = createServer((s) => taken.push(s.on("error", () => {})));
    await new Promise<void>((up) => silent.listen(0, "127.0.0.1", up));
    url = "ws://127.0.0.1:" + (silent.address() as { port: number }).port;
    leave = () => {
      for (const s of taken.splice(0)) s.destroy();
      silent.close();
    };
  });

  it("is given up after ten seconds, and not before", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let failed = "";
    const dial = webSocketDial({ url, WebSocket: PatientSocket })({ message: () => {}, closed: () => {} });
    dial.catch((e: Error) => (failed = e.message));
    await vi.waitFor(() => expect(taken).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(9000);
    expect(failed).toBe("");
    await vi.advanceTimersByTimeAsync(1100);
    vi.useRealTimers();
    await vi.waitFor(() => expect(failed).not.toBe(""));
  });
});

describe("coming back to the page", () => {
  it.each([
    ["while it waits for the next try", () => Promise.reject(new Error("no line"))],
    ["while a dial hangs", () => new Promise<never>(() => {})],
  ])("dials at once %s", async (_, gone) => {
    const core = mock.create({ step: 1 });
    let away = true;
    let dials = 0;
    const dial: Dial = (events) => {
      dials++;
      return away ? gone() : core.dial(events);
    };
    const client = new AriaClient({ dial, retryMinMs: 400, retryMaxMs: 60_000 });
    const stop = hurryWhenBack(client);
    leave = () => {
      stop();
      client.close();
    };
    await vi.waitFor(() => expect(dials).toBeGreaterThan(0));
    if (client.state === "waiting") await wait(1500);
    away = false;
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(client.state).toBe("open"), { timeout: 600 });
  });

  it("spares a dial that has only just begun, and closes it when it is still silent after three seconds", async () => {
    const silent = createServer(() => {});
    await new Promise<void>((up) => silent.listen(0, "127.0.0.1", up));
    const url = "ws://127.0.0.1:" + (silent.address() as { port: number }).port;
    const client = new AriaClient({ dial: webSocketDial({ url, WebSocket: PatientSocket }) });
    const stop = hurryWhenBack(client);
    leave = () => {
      stop();
      client.close();
      silent.close();
    };
    await wait(50);
    const epoch = client.connection.epoch;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(client.connection.epoch).toBe(epoch);
    await wait(2000);
    expect(client.connection.epoch).toBe(epoch);
    await vi.waitFor(() => expect(client.connection.epoch).toBeGreaterThan(epoch), { timeout: 1500 });
  });

  it("leaves a line that stands alone", async () => {
    const core = mock.create({ step: 1 });
    const client = new AriaClient({ dial: core.dial });
    const stop = hurryWhenBack(client);
    leave = () => {
      stop();
      client.close();
    };
    await vi.waitFor(() => expect(client.state).toBe("open"));
    const epoch = client.connection.epoch;
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("online"));
    await wait(50);
    expect(client.connection.epoch).toBe(epoch);
  });
});
