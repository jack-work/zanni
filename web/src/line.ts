import type { AriaClient } from "figaro-forms/aria";
import type { LinePlace } from "zanni-react/jotai/state/boot";

const DIAL_MS = 10_000;
const YOUNG_MS = 3000;
const REST_MS = 2000;
const dialling = new Set<WebSocket>();
const listeners = new Set<() => void>();
let newest: { readonly socket: WebSocket; readonly at: number } | undefined;
let restTimer: ReturnType<typeof setTimeout> | undefined;
let resting = false;
let touched = false;

function rest(on: boolean): void {
  if (resting === on) return;
  resting = on;
  for (const heed of [...listeners]) heed();
}

function dialBegins(socket: WebSocket): void {
  newest = { socket, at: performance.now() };
  clearTimeout(restTimer);
  restTimer = undefined;
  touched = false;
  rest(false);
}

function pauseBegins(socket: WebSocket): void {
  if (newest?.socket !== socket) return;
  clearTimeout(restTimer);
  restTimer = setTimeout(() => {
    restTimer = undefined;
    rest(true);
  }, REST_MS);
}

export class PatientSocket extends WebSocket {
  constructor(url: string | URL, protocols?: unknown) {
    super(url, protocols as string[] | undefined);
    const enough = setTimeout(() => this.close(), DIAL_MS);
    dialling.add(this);
    dialBegins(this);
    const over = () => {
      clearTimeout(enough);
      dialling.delete(this);
    };
    this.addEventListener("open", over);
    this.addEventListener("close", () => {
      over();
      pauseBegins(this);
    });
  }
}

export interface MindedLine extends LinePlace {
  readonly leave: () => void;
}

export function mindLine({ connection }: Pick<AriaClient, "connection">): MindedLine {
  let again: ReturnType<typeof setTimeout> | undefined;
  let hurried = -1;
  const down = () => !["open", "signedout", "closed"].includes(connection.state);
  const dialNow = () => {
    clearTimeout(again);
    if (document.visibilityState !== "visible" || !down() || connection.epoch === hurried) return;
    const busy = dialling.size > 0 || connection.live;
    const young = busy && newest ? YOUNG_MS - (performance.now() - newest.at) : 0;
    if (young > 0) {
      again = setTimeout(dialNow, young);
      return;
    }
    (connection as unknown as { retry: number }).retry = 0;
    connection.reconnectNow();
    hurried = connection.epoch;
    rest(false);
    for (const hung of [...dialling]) hung.close();
  };
  const ownDialUnderWay = () => connection.epoch === hurried + 1;
  const press = () => {
    if (!ownDialUnderWay()) dialNow();
  };
  const touch = () => {
    if (resting) dialNow();
    else touched = restTimer !== undefined;
  };
  const touchedBefore = () => {
    if (resting && touched) dialNow();
  };
  listeners.add(touchedBefore);
  document.addEventListener("visibilitychange", dialNow);
  window.addEventListener("online", dialNow);
  window.addEventListener("pointerdown", touch, true);
  window.addEventListener("keydown", touch, true);
  return {
    dialNow: press,
    rests: () => resting && down(),
    onRest: (heed) => {
      listeners.add(heed);
      return () => listeners.delete(heed);
    },
    leave: () => {
      clearTimeout(again);
      listeners.delete(touchedBefore);
      document.removeEventListener("visibilitychange", dialNow);
      window.removeEventListener("online", dialNow);
      window.removeEventListener("pointerdown", touch, true);
      window.removeEventListener("keydown", touch, true);
    },
  };
}
