import { createServer, type Server, type Socket } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webSocketDial, type Dial } from "figaro-forms";
import { AriaClient } from "figaro-forms/aria";
import { PatientSocket, mindLine } from "../src/line";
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
    const { leave: stop } = mindLine(client);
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
    const { leave: stop } = mindLine(client);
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
    const { leave: stop } = mindLine(client);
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

describe("the pause between two dials", () => {
  let server: Server;
  let port = 0;
  let dials: number[] = [];
  let client: AriaClient;
  let line: ReturnType<typeof mindLine>;
  const refuse = (s: Socket) => {
    dials.push(performance.now());
    s.destroy();
  };

  beforeEach(async () => {
    dials = [];
    server = createServer(refuse);
    await new Promise<void>((up) => server.listen(0, "127.0.0.1", up));
    port = (server.address() as { port: number }).port;
    client = new AriaClient({ dial: webSocketDial({ url: "ws://127.0.0.1:" + port, WebSocket: PatientSocket }), retryMinMs: 250, retryMaxMs: 30_000 });
    line = mindLine(client);
    leave = () => {
      line.leave();
      client.close();
      server.close();
    };
    (client.connection as unknown as { retry: number }).retry = 7;
    await vi.waitFor(() => expect(dials).toHaveLength(1));
  });

  it("ends at a press on Send, within half a second", async () => {
    await wait(200);
    line.dialNow();
    await vi.waitFor(() => expect(dials).toHaveLength(2), { timeout: 500 });
  });

  it("does not grow longer when Send is pressed again and again", async () => {
    await wait(200);
    for (let i = 0; i < 8; i++) {
      line.dialNow();
      await wait(100);
    }
    expect(dials.length).toBeGreaterThan(1);
  });

  it("says that it rests, and the first touch dials, once", async () => {
    let heard = 0;
    line.onRest(() => heard++);
    expect(line.rests()).toBe(false);
    await vi.waitFor(() => expect(line.rests()).toBe(true), { timeout: 2600 });
    expect(heard).toBe(1);
    for (let i = 0; i < 5; i++) window.dispatchEvent(new Event("pointerdown"));
    expect(line.rests()).toBe(false);
    await vi.waitFor(() => expect(dials).toHaveLength(2), { timeout: 500 });
    for (let i = 0; i < 5; i++) window.dispatchEvent(new Event("pointerdown"));
    await wait(200);
    expect(dials).toHaveLength(2);
  });

  it("keeps a touch that came when it had just begun", async () => {
    await wait(200);
    window.dispatchEvent(new Event("keydown"));
    await wait(1000);
    expect(dials).toHaveLength(1);
    await vi.waitFor(() => expect(dials).toHaveLength(2), { timeout: 1800 });
  });

  it("leaves a dial that is under way alone when he touches the page", async () => {
    server.removeListener("connection", refuse);
    server.on("connection", (s) => {
      dials.push(performance.now());
      s.on("error", () => {});
      leave = ((before) => () => (s.destroy(), before()))(leave);
    });
    await wait(200);
    line.dialNow();
    await vi.waitFor(() => expect(dials).toHaveLength(2));
    await wait(3300);
    window.dispatchEvent(new Event("pointerdown"));
    await wait(500);
    expect(dials).toHaveLength(2);
  });

  it("lets the dial of his own press go on, however often he presses Send again", async () => {
    server.removeListener("connection", refuse);
    server.on("connection", (s) => {
      dials.push(performance.now());
      s.on("error", () => {});
      leave = ((before) => () => (s.destroy(), before()))(leave);
    });
    await wait(200);
    line.dialNow();
    await vi.waitFor(() => expect(dials).toHaveLength(2));
    for (let i = 0; i < 9; i++) {
      line.dialNow();
      await wait(450);
    }
    expect(dials).toHaveLength(2);
  });
});
