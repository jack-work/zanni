import { readFileSync } from "node:fs";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import { AriaClient } from "figaro-forms/aria";
import { App } from "../src/app";
import { bootAtom } from "zanni-react/jotai";
import { mock, type MockCore } from "./mock";

type Step = { wait: number } | { type: string } | { tap: string } | { submit: true } | { clear: true } | { escape: true } | { more: true };

interface Row {
  name: string;
  pointer?: "fine" | "coarse";
  unattended?: boolean;
  endpoint?: { refuse?: string; delays?: Record<string, number>; page?: number };
  deny?: string[];
  type: string[];
  then?: Step[];
  expect: { status?: string; found: string[]; queries: string[]; befores?: (string | null)[]; hash?: string; snap?: string; field?: string; controls?: boolean; current?: string; fieldFocused?: boolean; labels?: string[] };
}

const fixture = JSON.parse(readFileSync("test/fixtures/figaro-find.json", "utf8")) as { attend: string; troupe: unknown; arias: unknown; rows: Row[] };

const media = window.matchMedia;
let core: MockCore;
let client: AriaClient;

async function attend(r: Row) {
  const denied = Object.fromEntries((r.deny ?? []).map((id) => [id, "not yours"]));
  const create = mock.create as (o: Record<string, unknown>) => MockCore;
  core = create({ step: 1, pageBytes: 3000, fixture: { attend: fixture.attend, troupe: fixture.troupe, arias: fixture.arias }, denied, ...(r.endpoint ? { find: r.endpoint } : {}) });
  client = new AriaClient({ dial: core.dial, pageBytes: 24000, retryMinMs: 20, retryMaxMs: 40 });
  const coarse = r.pointer === "coarse";
  window.matchMedia = ((q: string) => ({ matches: coarse && q.includes("coarse"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as never;
  window.location.hash = r.unattended ? "#/desk" : "#/desk/" + fixture.attend;
  const store = createStore();
  store.set(bootAtom, { stores: { desk: client }, store: "desk", audioUrl: "audio", sttUrl: "stt", mark: "" });
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
  await waitFor(() => expect(document.querySelector(".fw")!.getAttribute("data-link")).toBe("live"));
  await waitFor(() => expect(document.querySelector(".zr-pit-knob")).toBeTruthy());
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Open controls" }));
  });
  await waitFor(() => expect(field()).toBeTruthy());
}

const field = () => document.querySelector<HTMLInputElement>(".fw-pit input.fw-find-input");
const finds = () => core.calls.filter((c) => c.method === "figaro.list" && typeof c.params?.query === "string").map((c) => c.params);
const found = () => [...document.querySelectorAll<HTMLElement>(".fw-find-list .zr-pit-row")].filter((b) => b.dataset.id).map((b) => b.dataset.id);
const status = () => document.querySelector<HTMLElement>(".fw-find-note")?.textContent ?? null;
const snap = () => document.querySelector<HTMLElement>(".zr-pit")!.getAttribute("data-snap");
const sleep = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)));
const settle = () => sleep(600);

async function step(s: Step) {
  if ("wait" in s) return sleep(s.wait);
  if ("type" in s) return void fireEvent.change(field()!, { target: { value: s.type } });
  if ("tap" in s) {
    const b = document.querySelector<HTMLElement>(`.fw-find-list .zr-pit-row[data-id="${CSS.escape(s.tap)}"]`)!;
    act(() => void fireEvent.click(b));
  } else if ("submit" in s) act(() => void fireEvent.submit(field()!.form!));
  else if ("clear" in s) act(() => void fireEvent.click(document.querySelector<HTMLElement>(".fw-find-clear")!));
  else if ("escape" in s) act(() => void fireEvent.keyDown(field()!, { key: "Escape" }));
  else if ("more" in s) act(() => void fireEvent.click(document.querySelector<HTMLElement>(".fw-find-list .zr-pit-row[data-action='find-more']")!));
  await settle();
}

afterEach(() => {
  window.matchMedia = media;
  client?.close();
  window.location.hash = "";
  window.localStorage.clear();
});

describe("finding a figaro from the drawer (figaro-find.json)", () => {
  for (const r of fixture.rows) {
    it(r.name, async () => {
      await attend(r);
      for (const t of r.type) fireEvent.change(field()!, { target: { value: t } });
      if (!(r.then ?? []).some((s) => "wait" in s)) await settle();
      for (const s of r.then ?? []) await step(s);
      await settle();
      const e = r.expect;
      expect(finds().map((p) => p.query)).toEqual(e.queries);
      if (e.befores) expect(finds().map((p) => p.before ?? null)).toEqual(e.befores);
      expect(finds().every((p) => p.limit === 20 && Object.keys(p).every((k) => ["query", "limit", "before"].includes(k)))).toBe(true);
      expect(found()).toEqual(e.found);
      if (e.status !== undefined) expect(status()).toBe(e.status);
      if (e.hash !== undefined) expect(window.location.hash).toBe(e.hash);
      if (e.snap !== undefined) await waitFor(() => expect(snap()).toBe(e.snap));
      if (e.field !== undefined && snap() !== "closed") expect(field()!.value).toBe(e.field);
      if (e.controls !== undefined) expect(!!document.querySelector(".fw-pit .fw-controls")).toBe(e.controls);
      if (e.fieldFocused !== undefined) expect(document.activeElement === field()).toBe(e.fieldFocused);
      if (e.labels !== undefined) {
        expect([...document.querySelectorAll(".fw-find-list .zr-pit-row-label")].map((n) => n.textContent)).toEqual(e.labels);
        expect(document.querySelectorAll(".fw-find-list img").length).toBe(0);
      }
      if (e.current !== undefined) expect(document.querySelector<HTMLElement>(".fw-find-list .zr-pit-row[aria-current='true']")?.dataset.id).toBe(e.current);
    });
  }
});
