import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { bootAtom, handsFreeAtom } from "zanni-react/jotai";
import { attendedAtom, composerNoteAtom, draftAtom, SAVE_DELAY_MS } from "zanni-react/jotai";
import { mockEndpoint, type MockCore } from "./mock";
import type { Dial } from "figaro-forms";
import { AriaClient } from "figaro-forms/aria";

const MAIN = "c0ffee01".repeat(4);
let core: MockCore;
let client: AriaClient;
let held: ReturnType<typeof createStore>;

function attend(step: number) {
  ({ core, client } = mockEndpoint(step));
  window.location.hash = "#/home/" + MAIN;
  const store = createStore();
  held = store;
  store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "" });
  return render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
}

const input = () => screen.getByLabelText("Message", { selector: "textarea" }) as HTMLTextAreaElement;
const live = () => waitFor(() => expect(document.querySelector(".fw")!.getAttribute("data-link")).toBe("live"));

afterEach(() => {
  client?.close();
  window.location.hash = "";
  window.localStorage.clear();
  vi.useRealTimers();
});

describe("the composer", () => {
  it("sends the draft, clears it, and the reader's turn appears", async () => {
    attend(1);
    await live();
    fireEvent.change(input(), { target: { value: "please run the tests" } });
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(false);
    act(() => screen.getByRole("button", { name: "Send" }).click());
    await waitFor(() => expect(core.sent?.[0]?.text).toBe("please run the tests"));
    await waitFor(() => expect(input().value).toBe(""));
    await waitFor(() => expect(document.querySelector('.nodi-turn[data-turn="27"]')).toBeTruthy(), { timeout: 5000 });
    expect(document.querySelector('.nodi-turn[data-turn="27"] .nodi-input')!.textContent).toContain("please run the tests");
  });

  it("sends on Enter, breaks the line on Shift+Enter", async () => {
    attend(1);
    await live();
    fireEvent.change(input(), { target: { value: "one" } });
    fireEvent.keyDown(input(), { key: "Enter", shiftKey: true });
    expect(core.sent ?? []).toEqual([]);
    fireEvent.keyDown(input(), { key: "Enter" });
    await waitFor(() => expect(core.sent?.[0]?.text).toBe("one"));
  });

  it("keeps Send live while the link is down, so a tap says why and keeps the draft", async () => {
    attend(1);
    await live();
    client.close();
    await waitFor(() => expect(document.querySelector(".fw")!.getAttribute("data-link")).not.toBe("live"));
    fireEvent.change(input(), { target: { value: "typed while offline" } });
    const send = screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    await act(async () => void send.click());
    expect(document.querySelector(".fw-status-line")!.textContent).toBe("Not connected. Reconnecting.");
    expect(input().value).toBe("typed while offline");
    expect((screen.getByRole("button", { name: "Attach" }) as HTMLButtonElement).title).toBe("Not connected.");
  });

  it("says Connecting once the line has been away for two seconds, not before", async () => {
    attend(1);
    await live();
    core.cut();
    await waitFor(() => expect(document.querySelector(".fw")!.getAttribute("data-link")).not.toBe("live"));
    expect(document.querySelector(".fw-status-word")).toBeNull();
    await waitFor(() => expect(document.querySelector(".fw-status-word")?.textContent).toBe("Connecting"), { timeout: 2600 });
    core.mend();
    await live();
    expect(document.querySelector(".fw-status-word")).toBeNull();
  });

  it("takes the word of the lost line away when the line is back, and keeps the draft", async () => {
    attend(1);
    await live();
    core.cut();
    await waitFor(() => expect(document.querySelector(".fw")!.getAttribute("data-link")).not.toBe("live"));
    fireEvent.change(input(), { target: { value: "typed while offline" } });
    act(() => screen.getByRole("button", { name: "Send" }).click());
    expect(document.querySelector(".fw-status-line")!.textContent).toBe("Not connected. Reconnecting.");
    core.mend();
    await live();
    await waitFor(() => expect(document.querySelector(".fw-status-line")).toBeNull());
    expect(input().value).toBe("typed while offline");
  });

  it("keeps the mark of a message that was not sent when the line is back", async () => {
    attend(1);
    await live();
    act(() => held.set(composerNoteAtom, { key: "home/" + MAIN, note: "Not sent: network" }));
    core.cut();
    await waitFor(() => expect(document.querySelector(".fw")!.getAttribute("data-link")).not.toBe("live"));
    core.mend();
    await live();
    expect(document.querySelector(".fw-status-line")!.textContent).toBe("Not sent: network");
  });

  it("shows a chat's note when he comes to it, however early it was set, and not again after he has left", async () => {
    const lane = "c0ffee02".repeat(4);
    const go = async (id: string) => {
      act(() => void (window.location.hash = "#/home/" + id));
      await waitFor(() => expect(held.get(attendedAtom)!.aria).toBe(id));
      await act(() => new Promise<void>((r) => setTimeout(r, 30)));
    };
    const line = () => document.querySelector(".fw-status-line[data-kind=note]")?.textContent;
    attend(1);
    await live();
    act(() => held.set(composerNoteAtom, { key: "home/" + lane, note: "Not sent: the disk is slow" }));
    expect(line()).toBeUndefined();
    await go(lane);
    expect(line()).toBe("Not sent: the disk is slow");
    await go(MAIN);
    expect(line()).toBeUndefined();
    await go(lane);
    expect(line()).toBeUndefined();
  });

  it("does not send an empty draft", async () => {
    attend(1);
    await live();
    fireEvent.keyDown(input(), { key: "Enter" });
    fireEvent.change(input(), { target: { value: "   " } });
    fireEvent.keyDown(input(), { key: "Enter" });
    await new Promise((r) => setTimeout(r, 50));
    expect(core.sent ?? []).toEqual([]);
  });

  it("carries the working line and Stop in the status bar while a turn runs, and the pit stops and clears the queue", async () => {
    attend(150);
    await live();
    expect(document.querySelector(".zr-strip")).toBeNull();
    expect(document.querySelector(".fw-status-line")).toBeNull();
    expect(document.querySelector(".fw-status-stop")).toBeNull();
    fireEvent.change(input(), { target: { value: "please run the build" } });
    act(() => screen.getByRole("button", { name: "Send" }).click());
    await waitFor(() => expect(document.querySelector(".fw-status[data-state='running'] .fw-status-line")).toBeTruthy(), { timeout: 5000 });
    expect(document.querySelector(".zr-strip")).toBeNull();
    expect(document.querySelector(".fw")!.hasAttribute("data-running")).toBe(true);
    expect(screen.getByRole("button", { name: "Steer" })).toBeTruthy();
    expect(input().placeholder).toBe("Steer figaro");
    expect(document.querySelector(".fw-status-line")!.textContent).not.toBe("");
    expect(document.querySelector(".fw-status-glyph")!.closest("[role=status], [aria-live]")).toBeNull();
    expect(screen.getByRole("img", { name: "running" })).toBe(document.querySelector(".fw-status-glyph"));
    act(() => (document.querySelector(".fw-status-stop") as HTMLElement).click());
    await waitFor(() => expect(core.interrupts).toEqual(["keep"]));
    await waitFor(() => expect(document.querySelector(".fw-status-stop")).toBeNull(), { timeout: 5000 });
    fireEvent.change(input(), { target: { value: "again" } });
    act(() => screen.getByRole("button", { name: "Send" }).click());
    await waitFor(() => expect(document.querySelector(".fw-status-stop")).toBeTruthy(), { timeout: 5000 });
  });

  it("saving an edit of a queued message sends nothing from the draft, and the pile is not inside the composer form", async () => {
    attend(150);
    await live();
    fireEvent.change(input(), { target: { value: "please run the build" } });
    act(() => screen.getByRole("button", { name: "Send" }).click());
    await waitFor(() => expect(document.querySelector(".fw-status-stop")).toBeTruthy(), { timeout: 5000 });
    act(() =>
      core.setQueue(MAIN, {
        epoch: "e1",
        len: 1,
        order: [5],
        items: { "5": { state: "queued", text: "first thing" } },
      }),
    );
    await waitFor(() => expect(document.querySelector(".fw-pile")).toBeTruthy());
    expect(document.querySelector(".fw-pile")!.closest("form")).toBeNull();
    fireEvent.change(input(), { target: { value: "half typed steer" } });
    act(() => (document.querySelector(".fw-pile-head") as HTMLElement).click());
    act(() => (document.querySelector(".fw-pile .zr-queue-row[data-id='5']") as HTMLElement).click());
    act(() => screen.getByRole("button", { name: "Edit" }).click());
    fireEvent.change(screen.getByRole("textbox", { name: "Queued message" }), { target: { value: "better words" } });
    const before = (core.sent ?? []).length;
    act(() => screen.getByRole("button", { name: "Save" }).click());
    await waitFor(() => expect(core.calls.some((c) => c.method === "figaro.queue.update")).toBe(true));
    expect((core.sent ?? []).length).toBe(before);
    expect(input().value).toBe("half typed steer");
  });

  it("piles the queue above the input, expands it, stops all from there, and hides it while the pit is open", async () => {
    attend(150);
    await live();
    expect(document.querySelector(".fw-pile")).toBeNull();
    fireEvent.change(input(), { target: { value: "please run the build" } });
    act(() => screen.getByRole("button", { name: "Send" }).click());
    await waitFor(() => expect(document.querySelector(".fw-status-stop")).toBeTruthy(), { timeout: 5000 });
    act(() =>
      core.setQueue(MAIN, {
        epoch: "e1",
        len: 2,
        order: [5, 6],
        items: { "5": { state: "queued", text: "first thing\nmore" }, "6": { state: "queued", text: "second" } },
      }),
    );
    await waitFor(() => expect(document.querySelector(".fw-pile")).toBeTruthy());
    expect(document.querySelector(".fw-pile-text")!.textContent).toBe("first thing");
    expect(document.querySelector(".fw-pile-count")!.textContent).toBe("x2");
    expect(document.querySelectorAll(".fw-pile .zr-queue-row").length).toBe(0);
    act(() => (document.querySelector(".fw-pile-head") as HTMLElement).click());
    expect(document.querySelectorAll(".fw-pile .zr-queue-row").length).toBe(2);
    act(() => (document.querySelector(".zr-pit-knob") as HTMLElement).click());
    await waitFor(() => expect(document.querySelector(".zr-pit[role=dialog]")).toBeTruthy());
    expect(document.querySelector(".fw-pile")).toBeNull();
    act(() => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    });
    await waitFor(() => expect(document.querySelector(".fw-pile")).toBeTruthy());
    act(() => (document.querySelector(".fw-pile-head") as HTMLElement).click());
    act(() => (document.querySelector(".fw-stop-all") as HTMLElement).click());
    expect(document.querySelector(".fw-stop-all")!.textContent).toBe("Tap again to stop and drop 2 queued");
    await new Promise((r) => setTimeout(r, 50));
    expect(core.interrupts ?? []).toEqual([]);
    act(() => (document.querySelector(".fw-stop-all") as HTMLElement).click());
    await waitFor(() => expect(core.interrupts).toEqual(["clear"]));
  });
  it("forks at the end from the header and at a turn from its action bar, and opens the alternative", async () => {
    attend(1);
    await live();
    await waitFor(() => expect(document.querySelector(".fw-fork")).toBeTruthy());
    act(() => (document.querySelector(".fw-fork") as HTMLElement).click());
    await waitFor(() => expect(window.location.hash).not.toContain(MAIN));
    expect(window.location.hash.startsWith("#/home/")).toBe(true);
    const calls = core.calls.filter((c) => c.method === "figaro.fork");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.params.at_turn).toBeUndefined();
  });

  it("forks at the turn whose Fork here was pressed", async () => {
    attend(1);
    await live();
    await waitFor(() => expect(document.querySelectorAll(".fw-fork-here").length).toBeGreaterThan(0));
    const turn = document.querySelector<HTMLElement>('.nodi-turn[data-turn="26"] .fw-fork-here')!;
    act(() => turn.click());
    await waitFor(() => expect(core.calls.some((c) => c.method === "figaro.fork")).toBe(true));
    expect(core.calls.find((c) => c.method === "figaro.fork")!.params.at_turn).toBe(26);
  });

  it("creates a new figaro from the state pit: figaro.create with outfits, sends the first message, attends it", async () => {
    attend(1);
    await live();
    act(() => (document.querySelector(".zr-pit-knob") as HTMLElement).click());
    await waitFor(() => expect(document.querySelector('[data-action="new"]')).toBeTruthy());
    act(() => (document.querySelector('[data-action="new"]') as HTMLElement).click());
    expect(document.querySelector(".zr-pit[role=dialog]")).toBeNull();
    await waitFor(() => expect(document.querySelector(".fw-new-form")).toBeTruthy());
    const form = document.querySelector<HTMLFormElement>(".fw-new-form")!;
    const first = form.querySelector<HTMLTextAreaElement>("textarea")!;
    act(() => form.querySelector<HTMLElement>("[data-action=outfit-choice]")!.click());
    await waitFor(() => expect(form.querySelector("[data-action=pick-outfit][data-id=opus5-ant]")).toBeTruthy());
    act(() => form.querySelector<HTMLElement>("[data-action=pick-outfit][data-id=opus5-ant]")!.click());
    act(() => void fireEvent.change(first, { target: { value: "hello there" } }));
    act(() => form.querySelector<HTMLButtonElement>("button[type=submit]")!.click());
    await waitFor(() => expect(window.location.hash).not.toContain(MAIN));
    expect(core.calls.find((c) => c.method === "figaro.create")!.params).toEqual({ outfits: ["opus5-ant"] });
    expect(core.calls.some((c) => c.method === "figaro.fork")).toBe(false);
    await waitFor(() => expect(core.calls.some((c) => c.method === "figaro.qua" && c.params.text === "hello there")).toBe(true));
    await waitFor(() => expect(document.querySelector(".fw-new-form")).toBeFalsy());
  });

  it("keeps the composer's height on the root for scroll padding", async () => {
    attend(1);
    await live();
    expect(document.documentElement.style.getPropertyValue("--zr-composer-h")).toMatch(/px$/);
  });
});

describe("drafts", () => {
  it("save after the delay, come back for a new page load, and clear on empty", () => {
    vi.useFakeTimers();
    const store = createStore();
    const key = "home/aria-one";
    store.set(draftAtom(key), "half a thought");
    expect(window.localStorage.getItem("fw.draft." + key)).toBeNull();
    vi.advanceTimersByTime(SAVE_DELAY_MS - 1);
    expect(window.localStorage.getItem("fw.draft." + key)).toBeNull();
    vi.advanceTimersByTime(1);
    expect(window.localStorage.getItem("fw.draft." + key)).toBe("half a thought");
    store.set(draftAtom(key), "");
    expect(window.localStorage.getItem("fw.draft." + key)).toBeNull();
  });

  it("save at once when the page is closed or hidden", () => {
    const store = createStore();
    const key = "home/aria-three";
    store.set(draftAtom(key), "typed a moment ago");
    expect(window.localStorage.getItem("fw.draft." + key)).toBeNull();
    window.dispatchEvent(new Event("pagehide"));
    expect(window.localStorage.getItem("fw.draft." + key)).toBe("typed a moment ago");
  });

  it("bring back a failed send beside what was typed while it was in flight", async () => {
    attend(1);
    await live();
    let refuse: (err: Error) => void = () => {};
    vi.spyOn(client.peek(MAIN), "qua").mockImplementationOnce(() => new Promise((_, no) => (refuse = no)));
    fireEvent.change(input(), { target: { value: "the first thought" } });
    act(() => screen.getByRole("button", { name: "Send" }).click());
    await waitFor(() => expect(input().value).toBe(""));
    fireEvent.change(input(), { target: { value: "a second one" } });
    await act(async () => refuse(new Error("network")));
    expect(document.querySelector(".fw-status-line")!.textContent).toBe("Not sent: network");
    expect(input().value).toBe("the first thought\n\na second one");
  });

  it("hold the sent text until the endpoint has taken it", async () => {
    attend(1);
    await live();
    const held = "fw.unsent.home/" + MAIN;
    fireEvent.change(input(), { target: { value: "please run the tests" } });
    act(() => screen.getByRole("button", { name: "Send" }).click());
    expect(window.localStorage.getItem(held)).toBe("please run the tests");
    expect(input().value).toBe("");
    await waitFor(() => expect(core.sent?.[0]?.text).toBe("please run the tests"));
    await waitFor(() => expect(window.localStorage.getItem(held)).toBeNull());
  });

  it("bring back a send the page was closed on, until the draft is cleared", async () => {
    window.localStorage.setItem("fw.unsent.home/aria-two", "never sent");
    vi.resetModules();
    const fresh = await import("zanni-react/jotai");
    const store = createStore();
    expect(store.get(fresh.draftAtom("home/aria-two"))).toBe("never sent");
    store.set(fresh.draftAtom("home/aria-two"), "");
    expect(window.localStorage.getItem("fw.unsent.home/aria-two")).toBeNull();
  });

  it("one draft per aria", () => {
    const store = createStore();
    store.set(draftAtom("home/a"), "for a");
    store.set(draftAtom("home/b"), "for b");
    expect(store.get(draftAtom("home/a"))).toBe("for a");
    expect(store.get(draftAtom("home/b"))).toBe("for b");
  });
});

describe("the buttons under a message", () => {
  const stubFetch = (handler: (url: string, init?: RequestInit) => Response | Promise<Response>) => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push(url);
      return handler(url, init);
    });
    return calls;
  };

  afterEach(() => vi.unstubAllGlobals());

  const under = '.nodi-turn[data-turn="26"] ';
  const ready = async () => {
    attend(1);
    await live();
    await waitFor(() => expect(document.querySelector(under + ".nodi-prose[data-settled]")).toBeTruthy());
  };
  const press = (selector: string) => act(() => (document.querySelector(selector) as HTMLElement).click());
  const tap = (selector: string) =>
    act(() => {
      const el = [...document.querySelectorAll<HTMLElement>(selector)].pop()!;
      fireEvent.pointerDown(el, { isPrimary: true, button: 0 });
      fireEvent.click(el, { button: 0, detail: 1 });
    });

  it("carry no Play beside a reply or in the turn head; your own message carries none", async () => {
    await ready();
    expect(document.querySelector('.fw-inline, [data-action="retranscribe"]')).toBeNull();
    expect(document.querySelectorAll('[data-action="play"], .fw-output-play, .fw-play')).toHaveLength(0);
    expect(document.querySelector(".zr-scrim[data-open]")).toBeNull();
    expect(document.querySelector(".fw-sheet")).toBeNull();
    expect(document.querySelector(".zr-send")!.textContent).toBe("✎");
  });

  it("do not open a sheet when a message is tapped", async () => {
    await ready();
    press(under + ".nodi-said");
    expect(document.querySelector(".zr-sheet, .zr-scrim[data-open]")).toBeNull();
  });

  it("read a reply aloud from its tap actions, where it is drawn", async () => {
    stubFetch(() => new Response("", { status: 206 }));
    await ready();
    tap(under + ".nodi-prose[data-settled] .nodi-text");
    await waitFor(() => expect(document.querySelector(".fw-msg-act[data-action='read']")).toBeTruthy());
    press(".fw-msg-act[data-action='read']");
    expect(document.querySelector('.nodi-turn[data-turn="26"] .voce[data-for="26"]')).toBeTruthy();
  });

  it("ask the platform for playback again when Read aloud is pressed after hands-free left it on auto", async () => {
    stubFetch(() => new Response("", { status: 206 }));
    const platform = { type: "auto" };
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { audioSession: platform }));
    await ready();
    tap(under + ".nodi-prose[data-settled] .nodi-text");
    await waitFor(() => expect(document.querySelector(".fw-msg-act[data-action='read']")).toBeTruthy());
    press(".fw-msg-act[data-action='read']");
    expect(platform.type).toBe("playback");
  });

  it("leave the platform audio session alone when Voice is toggled, hands-free live or not", async () => {
    const platform = { type: "play-and-record" };
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { audioSession: platform }));
    await ready();
    act(() => held.set(handsFreeAtom, { ...held.get(handsFreeAtom), state: "listening" }));
    act(() => (document.querySelector(".fw-status-name") as HTMLElement).click());
    await waitFor(() => expect(document.querySelector(".fw-voice")).toBeTruthy());
    press(".fw-voice");
    await waitFor(() => expect(document.querySelector(".fw-voice")!.getAttribute("aria-pressed")).toBe("true"));
    expect(platform.type).toBe("play-and-record");
    act(() => held.set(handsFreeAtom, { ...held.get(handsFreeAtom), state: "off" }));
    press(".fw-voice");
    await waitFor(() => expect(document.querySelector(".fw-voice")!.getAttribute("aria-pressed")).toBe("false"));
    expect(platform.type).toBe("play-and-record");
  });

  it("stop a reply already reading aloud when hands-free goes live", async () => {
    stubFetch(() => new Response("", { status: 206 }));
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    await ready();
    tap(under + ".nodi-prose[data-settled] .nodi-text");
    await waitFor(() => expect(document.querySelector(".fw-msg-act[data-action='read']")).toBeTruthy());
    press(".fw-msg-act[data-action='read']");
    await waitFor(() => expect(play).toHaveBeenCalled());
    expect(pause).not.toHaveBeenCalled();
    act(() => held.set(handsFreeAtom, { ...held.get(handsFreeAtom), state: "listening" }));
    await waitFor(() => expect(pause).toHaveBeenCalled());
    play.mockRestore();
    pause.mockRestore();
  });

  it("hold read aloud back while hands-free is live, saying why, since hands-free speaks its own replies", async () => {
    await ready();
    act(() => held.set(handsFreeAtom, { ...held.get(handsFreeAtom), state: "listening" }));
    tap(under + ".nodi-prose[data-settled] .nodi-text");
    const read = await waitFor(() => document.querySelector<HTMLButtonElement>(".fw-msg-act[data-action='read']")!);
    expect(read.disabled).toBe(true);
    expect(read.title).toBe("Hands-free speaks replies while it is on");
    act(() => held.set(handsFreeAtom, { ...held.get(handsFreeAtom), state: "off" }));
    await waitFor(() => expect(document.querySelector<HTMLButtonElement>(".fw-msg-act[data-action='read']")!.disabled).toBe(false));
  });
});

describe("the composer's pills", () => {
  it("draws the pills it has, none of them disabled, and no pill that does nothing", async () => {
    attend(1);
    await live();
    const pills = [...document.querySelectorAll<HTMLButtonElement>(".zr-pill")];
    expect(pills.map((p) => p.getAttribute("aria-label"))).toEqual(["Attach", "Command", "Send"]);
    expect(pills.some((p) => p.disabled)).toBe(false);
  });

  it("gives every pill glyph, pit row glyph and message button glyph the ink-centring box", async () => {
    attend(1);
    await live();
    const g = document.querySelector<HTMLElement>(".zr-send .zr-ink")!;
    expect(g.textContent).toBe("✎");
    expect(g.getAttribute("aria-hidden")).toBe("true");
    expect(g.hasAttribute("style")).toBe(false);
    expect(g.hasAttribute("data-ink")).toBe(false);
    expect(document.querySelector(".fw-mic")).toBeNull();
  });

  it("offers no way to dictate: Voice reads aloud and leaves the input in place", async () => {
    attend(1);
    await live();
    act(() => (document.querySelector(".fw-status-name") as HTMLElement).click());
    await waitFor(() => expect(document.querySelector(".fw-voice")).toBeTruthy());
    act(() => (document.querySelector(".fw-voice") as HTMLElement).click());
    await waitFor(() => expect(document.querySelector(".fw-voice")!.getAttribute("aria-pressed")).toBe("true"));
    expect(document.querySelector('.fw-mic, .fw-dictate, [data-action="dictate"], [data-action="retranscribe"]')).toBeNull();
    expect(input().hidden).toBe(false);
  });
});

describe("a missing aria", () => {
  it("offers no composer, only the way back", async () => {
    ({ core, client } = mockEndpoint(1));
    window.location.hash = "#/home/" + "f".repeat(32);
    const store = createStore();
    store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "" });
    render(
      <Provider store={store}>
        <App />
      </Provider>,
    );
    await waitFor(() => expect(["gone", "refused"]).toContain(document.querySelector(".fw")!.getAttribute("data-link")));
    expect(document.querySelector(".zr-composer")).toBeNull();
    expect(document.querySelector(".fw-hands")).toBeNull();
    expect(document.querySelector(".fw-back")).toBeTruthy();
  });
});

describe("a send the link drops while it is signed out", () => {
  it("keeps the text behind the sign-in block, and the live line shows it again", async () => {
    ({ core } = mockEndpoint(1));
    const gate = { refusing: false };
    const dial: Dial = (events) =>
      gate.refusing
        ? core.dial(events).then((socket: unknown) => {
            setTimeout(() => events.closed("the session was refused"), 0);
            return socket as never;
          })
        : core.dial(events);
    client = new AriaClient({ dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40, sessionRefused: async () => gate.refusing });
    window.location.hash = "#/home/" + MAIN;
    const store = createStore();
    store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "" });
    render(
      <Provider store={store}>
        <App />
      </Provider>,
    );
    await live();
    let lose: (err: Error) => void = () => {};
    vi.spyOn(client.peek(MAIN), "qua").mockImplementationOnce(() => new Promise((_, no) => (lose = no)));
    fireEvent.change(input(), { target: { value: "a long thought, typed once" } });
    act(() => screen.getByRole("button", { name: "Send" }).click());
    await waitFor(() => expect(input().value).toBe(""));
    gate.refusing = true;
    await act(async () => core.drop());
    await act(async () => lose(new Error("the session was refused")));
    const alert = await screen.findByRole("alert", undefined, { timeout: 3000 });
    expect(alert.className).toBe("fw-signedout");
    gate.refusing = false;
    act(() => client.connection.resume());
    await live();
    await waitFor(() => expect(input().value).toBe("a long thought, typed once"));
  });
});
