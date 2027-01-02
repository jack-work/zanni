import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TailClient, attachmentsAtom, bootAtom, forkAtom, mintFigaroAtom } from "zanni-react/jotai";
import { App } from "../src/app";
import { mock, type MockCore } from "./mock";

const MAIN = "c0ffee01".repeat(4);
const LANE = "c0ffee02".repeat(4);
const MINUTE = 60_000;

type Core = MockCore & { cutAt: "" | "before" | "after" | "silent"; quaRefusal: string };

let core: Core;
let client: TailClient;
let store: ReturnType<typeof createStore>;

const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const live = () => waitFor(() => expect(document.querySelector(".fw")!.getAttribute("data-link")).toBe("live"));
const box = () => screen.getByLabelText("Message", { selector: "textarea" }) as HTMLTextAreaElement;
const rows = () => [...document.querySelectorAll(".fw-unsent li")].map((n) => [n.querySelector(".fw-unsent-text")!.textContent, n.querySelector(".fw-unsent-word")!.textContent]);
const note = () => document.querySelector(".fw-status-line[data-kind=note]")?.textContent;
const got = () => (core.sent ?? []).map((m) => m.text);
const kept = () => Object.keys(localStorage).filter((k) => k.startsWith("fw.outbox."));
const quas = () => core.calls.filter((c) => c.method === "figaro.qua").map((c) => c.params as { id?: string; text: string });
const say = async (text: string) => {
  fireEvent.change(box(), { target: { value: text } });
  await act(async () => void screen.getByRole("button", { name: /^(Send|Steer)$/ }).click());
};
const later = (ms: number) => {
  const now = Date.now;
  vi.spyOn(Date, "now").mockImplementation(() => now() + ms);
};

async function page(quaIds: boolean | "gateway-refuses" = true, on?: Core) {
  core = on ?? (mock.create({ step: 1, quaIds } as Parameters<typeof mock.create>[0]) as Core);
  client = new TailClient({ dial: core.dial, retryMinMs: 20, retryMaxMs: 40, callTimeoutMs: 300 });
  if (!on) window.location.hash = "#/home/" + MAIN;
  store = createStore();
  store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "" });
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
  await live();
}

async function closeAndOpen() {
  cleanup();
  client.close();
  core.mend();
  await page(true, core);
}

afterEach(() => {
  client.close();
  window.location.hash = "";
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a message whose line is cut", () => {
  it.each(["before", "after"] as const)("goes again by itself with the same id, cut %s figaro took it, and stands once", async (at) => {
    await page();
    core.cutAt = at;
    await say("only once");
    await waitFor(() => expect(rows()).toEqual([["only once", "Waits for the line"]]));
    expect(box().value).toBe("");
    expect(kept()).toHaveLength(1);
    core.mend();
    await waitFor(() => expect(rows()).toEqual([]));
    expect(got()).toEqual(["only once"]);
    expect(quas()).toHaveLength(2);
    expect(quas()[0]!.id).toMatch(/^[0-9a-f]{32}$/);
    expect(quas()[1]!.id).toBe(quas()[0]!.id);
    expect(kept()).toEqual([]);
    expect(note()).toBeUndefined();
  });

  it("waits when it is pressed without a line, and several go in their order", async () => {
    await page();
    core.cut();
    await waitFor(() => expect(client.state).not.toBe("open"));
    for (const text of ["one", "two", "three"]) await say(text);
    expect(rows().map(([text]) => text)).toEqual(["one", "two", "three"]);
    core.mend();
    await waitFor(() => expect(kept()).toEqual([]));
    expect(got()).toEqual(["one", "two", "three"]);
  });

  it("dials at once when Send is pressed, and when a message that was not sent is tapped", async () => {
    await page();
    let dials = 0;
    store.set(bootAtom, (b) => ({ ...b, line: { dialNow: () => dials++, rests: () => true, onRest: () => () => {} } }));
    core.cut();
    await waitFor(() => expect(client.state).not.toBe("open"));
    expect(document.querySelector(".fw-status-word")!.textContent).toBe("Offline. Tap to retry");
    await say("now");
    expect(dials).toBe(1);
    later(11 * MINUTE);
    await say("behind it");
    await waitFor(() => expect(rows()[0]![1]).toBe("Not sent. Tap to send"));
    act(() => void fireEvent.click(document.querySelector(".fw-unsent-send")!));
    expect(dials).toBe(3);
  });

  it("goes again when figaro does not answer though the line stands", async () => {
    await page();
    core.cutAt = "silent";
    await say("is anybody there");
    await waitFor(() => expect(rows()).toHaveLength(1));
    await waitFor(() => expect(got()).toEqual(["is anybody there"]), { timeout: 4500 });
    expect(quas()[1]!.id).toBe(quas()[0]!.id);
  });

  it("goes also when he is in another chat by then", async () => {
    await page();
    core.cutAt = "before";
    await say("for the first chat");
    await waitFor(() => expect(rows()).toHaveLength(1));
    act(() => void (window.location.hash = "#/home/" + LANE));
    core.mend();
    await waitFor(() => expect(core.sent).toMatchObject([{ id: MAIN, text: "for the first chat" }]));
  });

  it("does not go by itself after ten minutes, nor what he pressed behind it; one tap sends it with its id", async () => {
    await page();
    core.cutAt = "after";
    await say("long ago");
    await waitFor(() => expect(rows()).toHaveLength(1));
    await say("behind it");
    later(11 * MINUTE);
    core.mend();
    await waitFor(() => expect(rows().map(([, word]) => word)).toEqual(["Not sent. Tap to send", "Not sent. Tap to send"]));
    await wait(100);
    expect(quas()).toHaveLength(1);
    act(() => void fireEvent.click(document.querySelector(".fw-unsent-send")!));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(quas()[1]!.id).toBe(quas()[0]!.id);
    expect(got()).toEqual(["long ago"]);
  });

  it("says that it was not sent once ten minutes are over, though the line is still down", async () => {
    await page();
    core.cut();
    await waitFor(() => expect(client.state).not.toBe("open"));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true });
    await say("nobody comes");
    expect(rows()).toEqual([["nobody comes", "Waits for the line"]]);
    await act(() => vi.advanceTimersByTimeAsync(9 * MINUTE));
    expect(rows()[0]![1]).toBe("Waits for the line");
    await act(() => vi.advanceTimersByTimeAsync(2 * MINUTE));
    expect(rows()[0]![1]).toBe("Not sent. Tap to send");
    vi.useRealTimers();
  });

  it("is not sent when he drops it while it waits, here or in another page", async () => {
    await page();
    core.cut();
    await waitFor(() => expect(client.state).not.toBe("open"));
    await say("dropped here");
    await say("dropped elsewhere");
    act(() => void screen.getAllByRole("button", { name: "Drop this message" })[0]!.click());
    const [left] = kept();
    localStorage.removeItem(left!);
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: left!, newValue: null })));
    expect(rows()).toEqual([]);
    core.mend();
    await live();
    await wait(100);
    expect(got()).toEqual([]);
  });

  it("does not go by itself once the page was closed, stands there and in the list as not sent, and goes at a tap, once", async () => {
    await page();
    core.cutAt = "after";
    await say("the page went away");
    await waitFor(() => expect(rows()).toHaveLength(1));
    await closeAndOpen();
    expect(rows()).toEqual([["the page went away", "Not sent. Tap to send"]]);
    await wait(100);
    expect(quas()).toHaveLength(1);
    act(() => void screen.getByRole("button", { name: "Open controls" }).click());
    await waitFor(() => expect(document.querySelector("[data-action=chat][data-id='" + MAIN + "'] .zr-pit-row-meta")?.textContent).toMatch(/not sent$/));
    act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    act(() => void fireEvent.click(document.querySelector(".fw-unsent-send")!));
    await waitFor(() => expect(kept()).toEqual([]));
    expect(got()).toEqual(["the page went away"]);
  });

  it.each([
    ["after", "a day old and there", 1, "It had arrived: it stands in the chat."],
    ["before", "a day old and lost", 1, undefined],
  ] as const)("a day later, cut %s it was taken, is looked for in the chat first", async (at, text, times, said) => {
    await page();
    core.cutAt = at;
    await say(text);
    await waitFor(() => expect(rows()).toHaveLength(1));
    const first = quas()[0]!.id;
    later(25 * 60 * MINUTE);
    core.mend();
    await waitFor(() => expect(rows()[0]![1]).toBe("Not sent. Tap to send"));
    act(() => void fireEvent.click(document.querySelector(".fw-unsent-send")!));
    await waitFor(() => expect(kept()).toEqual([]));
    expect(got()).toHaveLength(times);
    expect(note()).toBe(said);
    expect(quas().slice(1).every((q) => q.id !== first)).toBe(true);
  });

  it("goes at a tap that comes before the line stands, as soon as it does", async () => {
    await page();
    core.cutAt = "after";
    await say("tapped too early");
    await waitFor(() => expect(rows()).toHaveLength(1));
    await closeAndOpen();
    core.cut();
    await waitFor(() => expect(client.state).not.toBe("open"));
    act(() => void fireEvent.click(document.querySelector(".fw-unsent-send")!));
    expect(rows()).toEqual([["tapped too early", "Waits for the line"]]);
    core.mend();
    await waitFor(() => expect(kept()).toEqual([]));
    expect(got()).toEqual(["tapped too early"]);
    expect(quas()).toHaveLength(2);
  });

  it("can be dropped", async () => {
    await page();
    core.cutAt = "before";
    await say("never mind");
    await waitFor(() => expect(rows()).toHaveLength(1));
    await closeAndOpen();
    act(() => void screen.getByRole("button", { name: "Drop this message" }).click());
    expect(rows()).toEqual([]);
    expect(kept()).toEqual([]);
    expect(got()).toEqual([]);
  });
});

describe("a message that figaro or the gateway refuses", () => {
  it("comes back into the box with the reason, and what stood behind it does not overtake it", async () => {
    await page();
    core.cut();
    await waitFor(() => expect(client.state).not.toBe("open"));
    await say("first");
    await say("second");
    core.quaRefusal = "not saved yet: the disk is slow, send again";
    core.mend();
    await waitFor(() => expect(note()).toBe("Not sent: not saved yet: the disk is slow, send again"));
    expect(box().value).toBe("first");
    expect(rows()).toEqual([["second", "Not sent. Tap to send"]]);
    expect(got()).toEqual([]);
  });

  it("goes without an id where the gateway does not let one through, and as before from then on", async () => {
    await page("gateway-refuses");
    await say("an older gateway");
    await waitFor(() => expect(got()).toEqual(["an older gateway"]));
    await say("the next");
    await waitFor(() => expect(got()).toEqual(["an older gateway", "the next"]));
    expect(quas().map((q) => q.id !== undefined)).toEqual([true, false, false]);
    expect(kept()).toEqual([]);
    core.cutAt = "after";
    await say("cut");
    await waitFor(() => expect(note()).toMatch(/^Not sent: connection lost/));
    expect(box().value).toBe("cut");
  });

  it("carries no id at all to a figaro that does not name it", async () => {
    await page(false);
    await say("as ever");
    await waitFor(() => expect(got()).toEqual(["as ever"]));
    expect(quas()[0]!.id).toBeUndefined();
  });
});

describe("the first message of a chat he makes", () => {
  it.each([
    ["a new chat", () => store.set(mintFigaroAtom, { outfits: [], text: "to begin with" })],
    ["a fork", () => store.set(forkAtom, { turn: 0, text: "to begin with" })],
    ["a fork at a turn", () => store.set(forkAtom, { turn: 3, text: "to begin with" })],
  ])("goes again by itself in %s", async (_, make) => {
    await page();
    core.cutAt = "after";
    await act(async () => void (await make()));
    await waitFor(() => expect(rows()).toEqual([["to begin with", "Waits for the line"]]));
    expect(window.location.hash).not.toContain(MAIN);
    core.mend();
    await waitFor(() => expect(kept()).toEqual([]));
    expect(got()).toEqual(["to begin with"]);
  });
});

describe("a message with a picture", () => {
  const picture = { key: "a1", file: new File(["x"], "cat.png", { type: "image/png" }), name: "cat.png", kind: "image", bytes: 1, id: "", images: 1, status: "ready" as const, at: Date.now(), error: "" };
  const begin = async () => {
    let n = 0;
    vi.spyOn(window, "fetch").mockImplementation(async () => new Response(JSON.stringify({ ok: false, id: "up" + ++n, kind: "image", name: "cat.png", bytes: 1, images: 1 }), { status: 200 }));
    await page();
    act(() => store.set(attachmentsAtom("home/" + MAIN), [{ ...picture, id: "up0" }]));
    core.cutAt = "before";
    await say("look at this");
    await waitFor(() => expect(rows()).toHaveLength(1));
  };

  it("takes the picture with it when it goes again: the gateway has let the first one go", async () => {
    await begin();
    core.mend();
    await waitFor(() => expect(core.calls.filter((c) => c.method === "figaro.qua").length).toBe(2));
    const sent = core.calls.filter((c) => c.method === "figaro.qua").map((c) => (c.params as { attachments?: string[] }).attachments);
    expect(sent).toEqual([["up0"], ["up1"]]);
  });

  it("says that the picture went with the closed page, and gives the words back", async () => {
    await begin();
    await closeAndOpen();
    act(() => void fireEvent.click(document.querySelector(".fw-unsent-send")!));
    await waitFor(() => expect(note()).toBe("Not sent: its files went with the closed page. Attach them again."));
    expect(box().value).toBe("look at this");
    expect(got()).toEqual([]);
  });
});
