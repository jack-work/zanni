import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { bootAtom, helpOpenAtom } from "zanni-react/jotai";
import { mock, mockEndpoint, type MockCore } from "./mock";
import { AriaClient, ForkedButUnsent } from "figaro-forms/aria";

let core: MockCore;
let client: AriaClient;
let store: ReturnType<typeof createStore>;

function open(hash: string, step = 1) {
  ({ core, client } = mockEndpoint(step));
  window.location.hash = hash;
  store = createStore();
  store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "" });
  return render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
}

const app = () => document.querySelector<HTMLElement>(".fw")!;
const shown = () => [...document.querySelectorAll<HTMLElement>(".nodi-turn")].map((n) => Number(n.dataset.turn));

async function openTree() {
  await waitFor(() => expect(document.querySelector(".zr-pit-knob")).toBeTruthy());
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Open controls" }));
  });
  act(() => {
    fireEvent.click(document.querySelector(".zr-pit-row[data-action='tree']")!);
  });
}

afterEach(() => {
  client?.close();
  window.location.hash = "";
});

describe("the pit's names", () => {
  it("names the dialog and heads it for the view it shows, and names the way back", async () => {
    open("#/");
    await openTree();
    const dialog = await screen.findByRole("dialog", { name: "Tree" });
    expect(within(dialog).getByRole("heading", { level: 2 }).textContent).toContain("Tree");
    const back = within(dialog).getByRole("button", { name: /^Back to / });
    act(() => {
      fireEvent.click(back);
    });
    await screen.findByRole("dialog", { name: "Controls" });
  });

  it("keeps focus inside the pit when a view replaces the control that had it", async () => {
    open("#/");
    await waitFor(() => expect(document.querySelector(".zr-pit-knob")).toBeTruthy());
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Open controls" }));
    });
    const recent = document.querySelector<HTMLElement>(".zr-pit-row[data-action='recent']")!;
    recent.focus();
    act(() => {
      fireEvent.click(recent);
    });
    const dialog = await screen.findByRole("dialog", { name: "Recent" });
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: /^Back to / }));
  });

  it("goes back to the list on Escape in a view, and closes on Escape at the list", async () => {
    open("#/");
    await openTree();
    const dialog = await screen.findByRole("dialog", { name: "Tree" });
    fireEvent.keyDown(within(dialog).getByRole("button", { name: /^Back to / }), { key: "Escape" });
    await screen.findByRole("dialog", { name: "Controls" });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(document.querySelector(".zr-pit")!.getAttribute("data-snap")).toBe("closed"));
  });
});

describe("Escape in a pit view", () => {
  const openRecent = async () => {
    open("#/home/" + "c0ffee01".repeat(4));
    await waitFor(() => expect(document.querySelector(".zr-pit-knob")).toBeTruthy());
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Open controls" }));
    });
    act(() => {
      fireEvent.click(document.querySelector(".zr-pit-row[data-action='recent']")!);
    });
    return screen.findByRole("dialog", { name: "Recent" });
  };

  it("closes a sheet drawn over the pit first, and leaves the view where it was", async () => {
    const pit = await openRecent();
    act(() => store.set(helpOpenAtom, true));
    await screen.findByRole("dialog", { name: "Commands" });
    const back = within(pit).getByRole("button", { name: /^Back to / });
    back.focus();
    fireEvent.keyDown(back, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Commands" })).toBeNull());
    expect(screen.getByRole("dialog", { name: "Recent" })).toBe(pit);
  });

  it("an Escape that ends an IME composition leaves the view open", async () => {
    const pit = await openRecent();
    const back = within(pit).getByRole("button", { name: /^Back to / });
    fireEvent.keyDown(back, { key: "Escape", isComposing: true });
    fireEvent.keyDown(back, { key: "Escape", keyCode: 229 });
    expect(screen.getByRole("dialog", { name: "Recent" })).toBe(pit);
    expect(document.querySelector(".zr-pit")!.getAttribute("data-snap")).not.toBe("closed");
  });
});

describe("drafts in the pit's forms", () => {
  const knob = () => screen.getByRole("button", { name: /controls$/ });
  const view = (action: string) =>
    act(() => {
      fireEvent.click(document.querySelector(".zr-pit-row[data-action='" + action + "']")!);
    });
  const backThenClose = async () => {
    await waitFor(() => expect(document.querySelector(".fw-pit-back")).toBeNull());
    expect(document.querySelector(".zr-pit")!.getAttribute("data-snap")).not.toBe("closed");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(document.querySelector(".zr-pit")!.getAttribute("data-snap")).toBe("closed"));
  };

  it("outlive an Escape in Fork at and in New figaro", async () => {
    open("#/home/" + "c0ffee01".repeat(4));
    await waitFor(() => expect(document.querySelector(".zr-pit-knob")).toBeTruthy());
    act(() => {
      fireEvent.click(knob());
    });
    await waitFor(() => expect(document.querySelector(".zr-pit-row[data-action='fork-at']:not(:disabled)")).toBeTruthy());
    view("fork-at");
    await screen.findByRole("textbox", { name: "First message" });
    const first = () => screen.getByRole("textbox", { name: "First message" }) as HTMLTextAreaElement;
    fireEvent.change(first(), { target: { value: "a fork draft" } });
    fireEvent.keyDown(first(), { key: "Escape" });
    await backThenClose();
    act(() => {
      fireEvent.click(knob());
    });
    view("fork-at");
    await screen.findByRole("textbox", { name: "First message" });
    expect(first().value).toBe("a fork draft");
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: /^Back to / }));
    });

    view("new");
    const sheet = await screen.findByRole("dialog", { name: "New figaro" });
    const text = within(sheet).getByRole("textbox", { name: "First message" }) as HTMLTextAreaElement;
    fireEvent.change(text, { target: { value: "a new draft" } });
    fireEvent.keyDown(text, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New figaro" })).toBeNull());
    act(() => {
      fireEvent.click(knob());
    });
    view("new");
    const again = await screen.findByRole("dialog", { name: "New figaro" });
    expect((within(again).getByRole("textbox", { name: "First message" }) as HTMLTextAreaElement).value).toBe("a new draft");
  });

  const first = () => screen.getByRole("textbox", { name: "First message" }) as HTMLTextAreaElement;
  const openForkAt = async () => {
    await waitFor(() => expect(document.querySelector(".zr-pit-knob")).toBeTruthy());
    act(() => {
      fireEvent.click(knob());
    });
    await waitFor(() => expect(document.querySelector(".zr-pit-row[data-action='fork-at']:not(:disabled)")).toBeTruthy());
    view("fork-at");
    await screen.findByRole("textbox", { name: "First message" });
  };

  it("keep Fork at's draft with the figaro it was typed for, never another's", async () => {
    open("#/home/" + "c0ffee01".repeat(4));
    await openForkAt();
    fireEvent.change(first(), { target: { value: "meant for the first" } });
    fireEvent.keyDown(first(), { key: "Escape" });
    await backThenClose();
    act(() => {
      window.location.hash = "#/home/" + core.ids.lane;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await waitFor(() => expect(app().dataset.aria ?? window.location.hash).toContain(core.ids.lane));
    await openForkAt();
    expect(first().value).toBe("");
    fireEvent.keyDown(first(), { key: "Escape" });
    await backThenClose();
    act(() => {
      window.location.hash = "#/home/" + "c0ffee01".repeat(4);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await openForkAt();
    expect(first().value).toBe("meant for the first");
  });

  it("raise no keyboard on a touch screen: a view that opens on a field leaves it untouched until a tap", async () => {
    const media = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes("pointer: coarse"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
    try {
      open("#/home/" + "c0ffee01".repeat(4));
      (document.activeElement as HTMLElement | null)?.blur();
      await openForkAt();
      await screen.findByRole("textbox", { name: "First message" });
      await waitFor(() => expect(document.activeElement?.tagName).toBe("BUTTON"));
      expect(document.activeElement?.matches("input, textarea")).toBe(false);
    } finally {
      window.matchMedia = media;
    }
  });

  it("keep Fork at's draft when the fork fails, and drop it once a fork lands", async () => {
    open("#/home/" + "c0ffee01".repeat(4));
    const forkAt = vi.spyOn(client, "forkAt").mockRejectedValueOnce(new Error("no route to the daemon"));
    await openForkAt();
    fireEvent.change(first(), { target: { value: "say this first" } });
    const go = () => screen.getByRole("button", { name: /^Fork at / }) as HTMLButtonElement;
    await waitFor(() => expect(go().disabled).toBe(false));
    act(() => {
      fireEvent.click(go());
    });
    await waitFor(() => expect(forkAt).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(document.querySelector(".zr-pit")!.getAttribute("data-snap")).toBe("closed"));
    await openForkAt();
    await waitFor(() => expect(first().value).toBe("say this first"));
    await waitFor(() => expect(go().disabled).toBe(false));
    act(() => {
      fireEvent.click(go());
    });
    await waitFor(() => expect(forkAt).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(window.location.hash).not.toContain("c0ffee01".repeat(4)));
    act(() => {
      window.location.hash = "#/home/" + "c0ffee01".repeat(4);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await openForkAt();
    expect(first().value).toBe("");
  });
});

describe("a fork whose first message did not go", () => {
  it("lands on the fork with that message in its composer, ready to send again", async () => {
    open("#/home/" + "c0ffee01".repeat(4));
    vi.spyOn(client, "forkAt").mockRejectedValueOnce(new ForkedButUnsent({ alternative: core.ids.lane } as never, new Error("the endpoint closed")));
    await waitFor(() => expect(document.querySelector(".zr-pit-knob")).toBeTruthy());
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: /controls$/ }));
    });
    await waitFor(() => expect(document.querySelector(".zr-pit-row[data-action='fork-at']:not(:disabled)")).toBeTruthy());
    act(() => {
      fireEvent.click(document.querySelector(".zr-pit-row[data-action='fork-at']")!);
    });
    const first = await screen.findByRole("textbox", { name: "First message" });
    fireEvent.change(first, { target: { value: "say this first" } });
    const go = screen.getByRole("button", { name: /^Fork at / }) as HTMLButtonElement;
    await waitFor(() => expect(go.disabled).toBe(false));
    act(() => {
      fireEvent.click(go);
    });
    await waitFor(() => expect(window.location.hash).toContain(core.ids.lane));
    await waitFor(() => expect((screen.getByLabelText("Message", { selector: "textarea" }) as HTMLTextAreaElement).value).toBe("say this first"));
  });
});

describe("the list", () => {
  it("draws the topology as one tree, children under their parent, and a tap attends", async () => {
    open("#/");
    await openTree();
    await waitFor(() => expect(document.querySelectorAll(".zr-tree-row").length).toBeGreaterThan(5));
    expect(app().dataset.route).toBe("list");
    const depths = [...document.querySelectorAll<HTMLElement>(".zr-tree-row")].map((r) => r.dataset.depth);
    expect(depths).toContain("0");
    expect(depths).toContain("1");
    const rows = [...document.querySelectorAll(".zr-tree-row")].map((r) => r.textContent ?? "");
    expect(rows[1]).toMatch(/^arias \(\d+\)/);
    expect(rows.some((r) => /\(\d+\)  (@\S+  )*".+"/.test(r))).toBe(true);
    expect(rows.join("")).not.toMatch(/[│├└─]/);
    expect(document.querySelectorAll(".zr-tree th, .zr-tree button").length).toBe(0);
    const main = document.querySelector<HTMLElement>(".zr-tree-row[data-id='" + "c0ffee01".repeat(4) + "']")!;
    act(() => main.click());
    await waitFor(() => expect(window.location.hash).toBe("#/home/" + "c0ffee01".repeat(4)));
  });

  it("a attends the cursor row, x arms a kill and X kills at once, as the pager's pit does", async () => {
    open("#/");
    await openTree();
    await waitFor(() => expect(document.querySelectorAll(".zr-tree-row").length).toBeGreaterThan(5));
    const main = "c0ffee01".repeat(4);
    const kills = () => core.calls.filter((c) => c.method === "figaro.kill").map((c) => c.params.figaro_id);
    const tree = document.querySelector<HTMLElement>("[role='tree']")!;
    const press = (key: string) => act(() => void fireEvent.keyDown(tree, { key }));
    const row = document.querySelector<HTMLElement>(".zr-tree-row[data-id='" + main + "']")!;
    const cursorTo = async () => {
      for (let i = 0; i < 40 && document.querySelector("[data-cursor]")?.getAttribute("data-id") !== main; i++) press("j");
    };
    expect(row).toBeTruthy();
    await cursorTo();
    press("x");
    expect(kills()).toEqual([]);
    expect(document.body.textContent).toContain("press x again to kill");
    press("X");
    await waitFor(() => expect(kills()).toEqual([main]));
    press("a");
    await waitFor(() => expect(window.location.hash).toBe("#/home/" + main));
  });

  it("draws figaros only, as the pager's l: a role is no row, only the badge on its holder", async () => {
    open("#/");
    await openTree();
    await waitFor(() => expect(document.querySelector(".zr-tree-row[data-id='" + "c0ffee01".repeat(4) + "']")).toBeTruthy());
    const ids = [...document.querySelectorAll<HTMLElement>(".zr-tree-row")].map((r) => r.dataset.id!);
    expect(ids.filter((id) => id.startsWith("@") && !id.startsWith("@node:") && !id.startsWith("@arias:"))).toEqual([]);
    expect(document.querySelector(".zr-tree-row[data-id='" + "c0ffee01".repeat(4) + "'] .zr-tree-role")!.textContent).toContain("@zanni");
  });

  it("opens only the chain to the attended aria and the attended row itself, as the pager's revealOpen does", async () => {
    open("#/home/" + "c0ffee02".repeat(4));
    await openTree();
    await waitFor(() => expect(document.querySelectorAll(".zr-tree-row").length).toBeGreaterThan(5));
    const ids = () => [...document.querySelectorAll<HTMLElement>(".zr-tree-row")].map((r) => r.dataset.id);
    const main = "c0ffee01".repeat(4);
    const lane = "c0ffee02".repeat(4);
    const review = "c0ffee06".repeat(4);
    const engineer = "c0ffee04".repeat(4);
    const forms = "c0ffee05".repeat(4);
    expect(ids()).toContain(main);
    expect(ids()).toContain(lane);
    expect(ids()).toContain(review);
    expect(ids()).toContain(engineer);
    expect(ids()).not.toContain(forms);
  });

  it("shows a fork in the tree live: the @arias delta is applied and the form is re-read", async () => {
    open("#/home/" + "c0ffee02".repeat(4));
    await openTree();
    await waitFor(() => expect(document.querySelectorAll(".zr-tree-row").length).toBeGreaterThan(5));
    const reads = core.calls.filter((c) => c.method === "figaro.form" && c.params.figaro_id === "@arias").length;
    const forked = await client.peek("c0ffee02".repeat(4)).fork({ atTurn: 1 });
    await waitFor(() => expect(core.calls.filter((c) => c.method === "figaro.form" && c.params.figaro_id === "@arias").length).toBeGreaterThan(reads));
    await waitFor(() => expect(document.querySelector(".zr-tree-row[data-id='" + forked.alternative + "']")).toBeTruthy());
  });

  it("counts a row's forks as the pager's l does and shows no count without any, and takes the bar's mantra from the aria's own facts", async () => {
    open("#/");
    await openTree();
    await waitFor(() => expect(document.querySelector(".zr-tree-row[data-id='" + "c0ffee08".repeat(4) + "']")).toBeTruthy());
    expect(document.querySelector(".zr-tree-row[data-id='" + "c0ffee08".repeat(4) + "']")!.textContent).toBe('Scratch 2  "Scratch 2"');
    expect(document.querySelector(".zr-tree-row[data-id='" + "c0ffee01".repeat(4) + "'] .zr-tree-count")!.textContent).toBe(" (2)");
    expect(document.querySelector(".zr-tree-row[data-id='" + "c0ffee04".repeat(4) + "'] .zr-tree-count")!.textContent).toBe(" (5)");
    act(() => {
      window.location.hash = "#/home/" + "c0ffee08".repeat(4);
    });
    await waitFor(() => expect(document.querySelector(".fw-status-mantra")?.textContent).toBe("Scratch 2"));
  });

  it("counts the troupe row's own keys, not a fixed one", async () => {
    open("#/");
    await openTree();
    await waitFor(() => expect(document.querySelector(".zr-tree-row[data-id^='@node:']")).toBeTruthy());
    await waitFor(() => expect(document.querySelector(".zr-tree-row[data-id^='@node:']")!.textContent).toContain("(2)"));
  });

  it("says what it is waiting on", async () => {
    open("#/");
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Open controls" }));
    });
    act(() => {
      fireEvent.click(document.querySelector(".zr-pit-row[data-action='tree']")!);
    });
    expect(screen.getByText("Loading the topology.")).toBeTruthy();
    await waitFor(() => expect(document.querySelectorAll(".zr-tree-row").length).toBeGreaterThan(0));
    expect(screen.queryByText("Loading the topology.")).toBeNull();
  });
});

describe("attending an aria", () => {
  it("reads the tail, goes live, and marks the aria current in the list", async () => {
    open("#/home/" + "c0ffee01".repeat(4));
    await waitFor(() => expect(app().dataset.link).toBe("live"));
    await waitFor(() => expect(shown().length).toBeGreaterThan(0));
    const first = shown();
    expect(first[first.length - 1]).toBe(26);
    expect(first.length).toBeLessThan(26);
    expect(first).toEqual([...first].sort((a, b) => a - b));
    expect(app().dataset.route).toBe("aria");
    await openTree();
    await waitFor(() => expect(document.querySelector(".zr-tree-row[aria-selected='true']")).toBeTruthy());
  });

  it("draws unknown nodes by name, who said what, and tool blocks open", async () => {
    open("#/home/" + "c0ffee01".repeat(4) + ":7");
    await waitFor(() => expect(document.querySelector('.nodi-turn[data-turn="7"]')).toBeTruthy(), { timeout: 5000 });
    await waitFor(() => expect(document.querySelector(".fw-note[role=status]")).toBeNull());
    const turn = document.querySelector<HTMLElement>('.nodi-turn[data-turn="7"]')!;
    const tool = turn.querySelector<HTMLDetailsElement>(".nodi-tool")!;
    expect(tool.open).toBe(true);
    expect(within(turn).getByText("Arguments")).toBeTruthy();
    expect(tool.querySelector(".nodi-tool-args")!.textContent).toContain("go test");
    expect(tool.querySelector(".nodi-clipped")!.textContent).toContain("clipped");
  });

  it("shows hostile text as the characters it is and boxes bidi and zero width marks", async () => {
    open("#/home/" + "c0ffee01".repeat(4) + ":3");
    await waitFor(() => expect(document.querySelector('.nodi-turn[data-turn="3"]')).toBeTruthy(), { timeout: 5000 });
    const turn = document.querySelector<HTMLElement>('.nodi-turn[data-turn="3"]')!;
    expect(turn.textContent).toContain('<img src=x onerror="window.__pwned=1">');
    expect(turn.textContent).toContain("U+202E");
    expect(turn.textContent).toContain("U+200B");
    expect(document.querySelectorAll("img:not(.fw-head), script, iframe, svg, style").length).toBe(0);
    expect(turn.querySelector('a[href^="javascript"]')).toBeNull();
    for (const n of document.querySelectorAll("*")) for (const a of n.attributes) expect(/^on/i.test(a.name)).toBe(false);
  }, 15000);

  it("says a failed page of earlier turns at the top, where the reader asked for it, as a status", async () => {
    const main = "c0ffee01".repeat(4);
    open("#/home/" + main);
    await waitFor(() => expect(document.querySelector(".fw-older")).toBeTruthy());
    vi.spyOn(client.peek(main), "loadOlder").mockRejectedValue(new Error("endpoint closed"));
    act(() => document.querySelector<HTMLElement>(".fw-older")!.click());
    const note = await waitFor(() => {
      const el = document.querySelector<HTMLElement>(".fw-note[role=status]");
      expect(el?.textContent).toBe("Could not load earlier turns: endpoint closed");
      return el!;
    });
    expect(note.compareDocumentPosition(document.querySelector(".nodi-turns")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says it is finding a linked turn while it pages back, and says so when the turn is not there", async () => {
    open("#/home/" + "c0ffee01".repeat(4) + ":999");
    await waitFor(() => expect(document.querySelector(".fw-note[role=status]")?.textContent).toBe("Finding turn 999."));
    await waitFor(() => expect(document.querySelector(".fw-note[role=status]")?.textContent).toBe("Turn 999 could not be reached; showing the latest."), { timeout: 12000 });
  }, 15000);

  it("says so when the aria is not there", async () => {
    open("#/home/" + "f".repeat(32));
    await waitFor(() => expect(app().dataset.link).toBe("gone"));
    expect(document.querySelector(".fw-main")!.textContent).toContain("No such aria");
  });

  it("names a store that is not wired", async () => {
    open("#/nowhere/" + "c0ffee01".repeat(4));
    expect(document.querySelector(".fw-main")!.textContent).toContain("No such store: nowhere");
  });
});

describe("a close storm", () => {
  it("says Reconnecting, keeps the composer and its draft, and goes live again by itself while the session holds", async () => {
    core = mock.create({ step: 1, pageBytes: 3000 });
    let gate: Promise<void> | undefined;
    let lift = () => {};
    client = new AriaClient({
      dial: async (events) => {
        if (gate) await gate;
        return core.dial(events);
      },
      pageBytes: 24000,
      retryMinMs: 5,
      retryMaxMs: 10,
      sessionRefused: async () => false,
    });
    window.location.hash = "#/home/" + "c0ffee01".repeat(4);
    const store = createStore();
    store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "" });
    render(
      <Provider store={store}>
        <App />
      </Provider>,
    );
    await waitFor(() => expect(app().dataset.link).toBe("live"));
    const box = () => screen.getByLabelText("Message", { selector: "textarea" }) as HTMLTextAreaElement;
    fireEvent.change(box(), { target: { value: "half a thought" } });
    for (let i = 0; i < 5; i++) {
      await waitFor(() => expect(client.connection.state).toBe("open"));
      if (i === 4) gate = new Promise<void>((r) => (lift = r));
      act(() => void core.drop());
      await waitFor(() => expect(client.connection.state).not.toBe("open"));
    }
    await waitFor(() => expect(app().dataset.link).toBe("reconnecting"));
    expect(document.querySelector(".fw-status-word")!.textContent).toBe("Reconnecting");
    expect(document.querySelector(".fw-signedout")).toBeNull();
    expect(box().value).toBe("half a thought");
    gate = undefined;
    lift();
    await waitFor(() => expect(app().dataset.link).toBe("live"));
    expect(document.querySelector(".fw-status-word")).toBeNull();
    expect(box().value).toBe("half a thought");
  });
});

describe("bench hooks", () => {
  it("marks the attach start and the first painted frame, and carries the stable test ids", async () => {
    performance.clearMarks();
    open("#/home/" + "c0ffee01".repeat(4));
    expect(performance.getEntriesByName("figchat:attach").length).toBe(1);
    expect(window.__figchat).toEqual({});
    await waitFor(() => expect(window.__figchat?.firstFrame).toBeGreaterThan(0));
    const attach = performance.getEntriesByName("figchat:attach")[0]!;
    const frame = performance.getEntriesByName("figchat:first-frame");
    expect(frame.length).toBe(1);
    expect(frame[0]!.startTime).toBeGreaterThanOrEqual(attach.startTime);
    expect(Object.keys(window).filter((k) => k.startsWith("__figchat"))).toEqual(["__figchat"]);
    for (const id of ["composer-input", "send", "transcript-scroller", "pit-grip"]) expect(document.querySelectorAll('[data-testid="' + id + '"]').length, id).toBe(1);
    await openTree();
    await waitFor(() => expect(document.querySelectorAll('[data-testid="topology-row"]').length).toBeGreaterThan(5));
    expect(document.querySelector('[data-testid="composer-input"]')!.tagName).toBe("TEXTAREA");
  });
});

describe("the control pit", () => {
  it("shows the status rows from the aria's metrics and bound form below the actions", async () => {
    open("#/home/" + "c0ffee01".repeat(4));
    await waitFor(() => expect(document.querySelector(".fw-status-handle")).toBeTruthy());
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Open controls" }));
    });
    await waitFor(() => expect(document.querySelector(".fw-pit-status .fw-pit-fact[data-key='started']")).toBeTruthy());
    const labels = [...document.querySelectorAll(".fw-pit-status dt")].map((n) => n.textContent);
    expect(labels).toEqual(expect.arrayContaining(["aria", "status", "tokens", "cache", "started"]));
    const order = ["aria", "status", "mantra", "route", "context", "tokens", "cache", "started"].filter((l) => labels.includes(l));
    expect(labels).toEqual(order);
    const row = (k: string) => document.querySelector(".fw-pit-status .fw-pit-fact[data-key='" + k + "'] dd")?.textContent;
    expect(row("aria")).toContain("c0ffee01".repeat(4));
    expect(row("started")).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
    expect(row("tokens")).toMatch(/^in .+ · out .+$/);
    const status = document.querySelector(".fw-pit-status")!;
    const actions = document.querySelector(".zr-pit-list")!;
    expect(status.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(document.querySelector('.fw-controls [data-action="new"]')!.textContent).toBe("New");
  });
});

describe("the queue pit", () => {
  const main = "c0ffee01".repeat(4);
  const filled = {
    epoch: "e1",
    len: 2,
    order: [5, 6],
    items: { "5": { state: "queued", text: "first thing\nmore" }, "6": { state: "committing", text: "second" } },
  };
  const openQueue = async () => {
    open("#/home/" + main);
    await waitFor(() => expect(document.querySelector(".fw-status-handle")).toBeTruthy());
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Open controls" }));
    });
    act(() => {
      fireEvent.click(document.querySelector(".zr-pit-row[data-action='queue']")!);
    });
  };

  it("says the message queue is empty when nothing waits", async () => {
    await openQueue();
    await waitFor(() => expect(screen.getByText("message queue is empty")).toBeTruthy());
  });

  it("lists the queued prompts with the pager's marks and drops one by id", async () => {
    await openQueue();
    act(() => core.setQueue(main, filled));
    await waitFor(() => expect(document.querySelectorAll(".zr-queue-row").length).toBe(2));
    const rows = [...document.querySelectorAll(".zr-queue-row")].map((r) => r.textContent);
    expect(rows).toEqual(["·first thing", "→second"]);
    fireEvent.click(document.querySelector(".zr-queue-row[data-id='5']")!);
    fireEvent.click(screen.getByRole("button", { name: "Drop" }));
    await waitFor(() => expect(document.querySelectorAll(".zr-queue-row").length).toBe(1));
    expect(core.calls.find((c) => c.method === "figaro.queue.delete")!.params).toEqual({ figaro_id: main, epoch: "e1", ids: [5] });
  });

  it("edits a prompt in place", async () => {
    await openQueue();
    act(() => core.setQueue(main, filled));
    await waitFor(() => expect(document.querySelectorAll(".zr-queue-row").length).toBe(2));
    fireEvent.click(document.querySelector(".zr-queue-row[data-id='5']")!);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Queued message" }), { target: { value: "better words" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(document.querySelector(".zr-queue-row[data-id='5']")!.textContent).toContain("better words"));
    expect(core.calls.find((c) => c.method === "figaro.queue.update")!.params).toEqual({ figaro_id: main, epoch: "e1", id: 5, text: "better words" });
  });

  it("says why when the daemon refuses a drop", async () => {
    await openQueue();
    act(() => core.setQueue(main, filled));
    await waitFor(() => expect(document.querySelectorAll(".zr-queue-row").length).toBe(2));
    fireEvent.click(document.querySelector(".zr-queue-row[data-id='6']")!);
    fireEvent.click(screen.getByRole("button", { name: "Drop" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("queue rm 6: committing"));
  });
});

describe("the state pit writes", () => {
  const openState = async () => {
    open("#/home/" + "c0ffee01".repeat(4));
    await waitFor(() => expect(document.querySelector(".fw-status-handle")).toBeTruthy());
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Open controls" }));
    });
    act(() => {
      fireEvent.click(screen.getByText("State"));
    });
    await waitFor(() => expect(document.querySelector(".zr-tree-row[data-id='mantra']")).toBeTruthy());
  };

  const sets = () => (core as MockCore & { sets?: { keys: string[] }[] }).sets ?? [];

  it("sets the mantra from a tap on its value, and the tree shows the new one", async () => {
    await openState();
    fireEvent.click(document.querySelector(".zr-tree-row[data-id='mantra']")!);
    const box = screen.getByRole("textbox", { name: "mantra" }) as HTMLTextAreaElement;
    expect(document.activeElement).toBe(box);
    fireEvent.change(box, { target: { value: "Edited from the web" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(document.querySelector(".zr-tree-row[data-id='mantra']")?.textContent).toContain("Edited from the web"));
    expect(sets()[0]?.keys).toEqual(["mantra"]);
  });

  it("edits a key that has a dot in its name, and makes no second one beside it", async () => {
    await openState();
    const aria = "c0ffee01".repeat(4);
    const world = core as MockCore & { arias: Record<string, { edited?: object }>; formOf(id: string): { releases?: object }; pushForm(id: string): void };
    act(() => {
      world.arias[aria]!.edited = { ...world.formOf(aria), releases: { "v0.6.4": "cut" } };
      world.pushForm(aria);
    });
    const row = async (at: string) => {
      await waitFor(() => expect(document.querySelector(`.zr-tree-row[data-id='${at}']`)).toBeTruthy());
      return document.querySelector(`.zr-tree-row[data-id='${at}']`)!;
    };
    const branch = await row("releases");
    if (branch.getAttribute("aria-expanded") === "false") fireEvent.click(branch);
    fireEvent.click(await row("releases.v0.6.4"));
    const box = screen.getByRole("textbox", { name: "v0.6.4" }) as HTMLTextAreaElement;
    expect(box.value).toBe("cut");
    fireEvent.change(box, { target: { value: "live" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sets()).toHaveLength(1));
    expect(world.formOf(aria).releases).toEqual({ "v0.6.4": "live" });
  });

  it("asks once more before it removes a value, and can put it back", async () => {
    await openState();
    fireEvent.click(document.querySelector(".zr-tree-row[data-id='mantra']")!);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(sets()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Remove it, yes" }));
    await waitFor(() => expect(sets()[0]?.keys).toEqual(["mantra"]));
    fireEvent.click(await screen.findByRole("button", { name: "Put it back" }));
    await waitFor(() => expect(document.querySelector(".zr-tree-row[data-id='mantra']")).toBeTruthy());
  });

  it("shows the refusal when a reserved key is tried, and keeps the words", async () => {
    await openState();
    fireEvent.click(screen.getByRole("button", { name: "Set a key" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Name of the new field" }), { target: { value: "system.wheel" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Value of the new field" }), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/system/));
    expect((screen.getByRole("textbox", { name: "Value of the new field" }) as HTMLTextAreaElement).value).toBe("x");
  });

  it("puts a new key under its path with dots, and never over one that is there", async () => {
    await openState();
    const add = (name: string, value: string) => {
      fireEvent.click(screen.getByRole("button", { name: "Set a key" }));
      fireEvent.change(screen.getByRole("textbox", { name: "Name of the new field" }), { target: { value: name } });
      fireEvent.change(screen.getByRole("textbox", { name: "Value of the new field" }), { target: { value } });
      fireEvent.click(screen.getByRole("button", { name: "Add" }));
    };
    add("wheel.count", "42");
    await waitFor(() => expect(sets()[0]?.keys).toEqual(["wheel.count"]));
    await waitFor(() => expect(screen.getByRole("button", { name: "Set a key" })).toBeTruthy());
    add("wheel.count", "43");
    expect(screen.getByRole("alert").textContent).toBe("There is a field of this name already.");
    expect(sets()).toHaveLength(1);
  });

  it("opens the editor on c over a leaf, and Escape returns to the tree", async () => {
    await openState();
    const tree = screen.getByRole("tree", { name: "Bound form" });
    tree.focus();
    let guard = 0;
    while (tree.querySelector("[data-cursor]")?.getAttribute("data-id") !== "mantra" && guard++ < 20) fireEvent.keyDown(tree, { key: "j" });
    fireEvent.keyDown(tree, { key: "c" });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "mantra" }), { key: "Escape" });
    expect(screen.getByRole("tree", { name: "Bound form" })).toBeTruthy();
  });
});

describe("the landing", () => {
  function land(declared?: string[]) {
    ({ core, client } = mockEndpoint(1, 3000, declared));
    window.location.hash = "";
    const store = createStore();
    store.set(bootAtom, { stores: { home: client }, store: "home", audioUrl: "audio", sttUrl: "stt", mark: "", landing: true });
    render(
      <Provider store={store}>
        <App />
      </Provider>,
    );
    return store;
  }
  const created = () => core.calls.filter((c) => c.method === "figaro.create");

  it("creates one figaro with the landing outfit, attends it and opens the pit on the tree", async () => {
    land();
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/home\/[0-9a-f]{32}$/));
    expect(created().map((c) => c.params)).toEqual([{ outfits: ["landing"] }]);
    await waitFor(() => expect(document.querySelector(".zr-pit[data-snap='half']")).toBeTruthy());
    await waitFor(() => expect(document.querySelector(".zr-pit .zr-tree")).toBeTruthy());
    expect(created()).toHaveLength(1);
  });

  it("falls back to no outfit when the daemon does not declare landing", async () => {
    land(["default"]);
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/home\/[0-9a-f]{32}$/));
    expect(created().map((c) => c.params)).toEqual([{ outfits: ["landing"] }, {}]);
  });

  it("an explicit #/ stays the list and nothing is created", async () => {
    open("#/");
    await waitFor(() => expect(document.querySelector(".zr-pit-knob")).toBeTruthy());
    expect(created()).toEqual([]);
  });
});
