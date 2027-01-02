import { useEffect } from "react";
import { rootVar } from "./rootvars";

export const KEYBOARD_MIN = 120;
export const TURN_SETTLE_MS = 1000;
const READING_MIN = 48;
const TURN_READ_MS = 50;

export interface ViewportFrame {
  readonly height: number;
  readonly top: number;
  readonly inset: number;
  readonly keyboard: boolean;
}

interface VisualViewportLike {
  readonly height: number;
  readonly offsetTop: number;
  readonly scale: number;
  addEventListener(type: "resize" | "scroll", fn: () => void): void;
  removeEventListener(type: "resize" | "scroll", fn: () => void): void;
}

export function frameOf(vv: Pick<VisualViewportLike, "height" | "offsetTop" | "scale">, layoutHeight: number, restHeight: number = layoutHeight, editing = false, scrolled = 0): ViewportFrame {
  if (Math.abs(vv.scale - 1) > 0.01) return { height: layoutHeight, top: 0, inset: 0, keyboard: false };
  const height = Math.round(vv.height);
  const windowShrank = editing && restHeight - layoutHeight >= KEYBOARD_MIN;
  const offset = Math.max(0, Math.round(vv.offsetTop));
  const top = windowShrank ? Math.min(offset, Math.max(0, layoutHeight - height, Math.round(scrolled))) : offset;
  const inset = Math.max(0, layoutHeight - top - height);
  const shrunkWithIt = windowShrank || (editing && restHeight - top - height >= KEYBOARD_MIN);
  return { height, top, inset, keyboard: layoutHeight - height >= KEYBOARD_MIN || shrunkWithIt };
}

const TYPABLE = "textarea, select, [contenteditable]:not([contenteditable='false']), input:not([type='button'], [type='checkbox'], [type='radio'], [type='submit'], [type='reset'], [type='range'], [type='color'], [type='file'])";

function editing(): boolean {
  const a = document.activeElement;
  return !!a && a !== document.body && a.matches(TYPABLE);
}

type ViewportSource = { visualViewport?: VisualViewportLike | null };

let restProbe: HTMLElement | undefined;

function restHeight(): number {
  if (!document.body) return 0;
  if (!restProbe || !restProbe.isConnected) {
    restProbe = document.createElement("div");
    restProbe.className = "zr-rest-probe";
    restProbe.setAttribute("aria-hidden", "true");
    document.body.appendChild(restProbe);
  }
  return Math.round(restProbe.getBoundingClientRect().height);
}

export function viewportHeight(): number {
  const vv = (window as unknown as ViewportSource).visualViewport;
  const f = vv ? frameOf(vv, window.innerHeight) : null;
  if (f?.keyboard) return f.height;
  return Math.max(f ? f.height : Math.round(window.innerHeight), restHeight());
}

function clear(): void {
  for (const name of ["--zr-vv-h", "--zr-vv-top", "--zr-kb"]) rootVar(name, null);
}

const keyboardListeners = new Set<(open: boolean) => void>();

export function onKeyboard(fn: (open: boolean) => void): () => void {
  keyboardListeners.add(fn);
  return () => keyboardListeners.delete(fn);
}

export function trackViewport(root: HTMLElement = document.documentElement): () => void {
  const vv = (window as unknown as ViewportSource).visualViewport;
  if (!vv) return () => {};
  let last = "";
  let open = false;
  let rest = Math.round(window.innerHeight);
  let room = rest;
  let width = Math.round(window.innerWidth);
  let settling: ReturnType<typeof setInterval> | undefined;
  let settleEnd = 0;
  let closingAt = -1;
  let valid = true;
  let unread = false;
  let dismissed = false;
  const stopSettling = () => {
    if (settling !== undefined) clearInterval(settling);
    settling = undefined;
  };
  const settle = () => {
    settleEnd = Date.now() + TURN_SETTLE_MS;
    if (settling !== undefined) return;
    settling = setInterval(() => {
      if (Date.now() >= settleEnd) stopSettling();
      write();
    }, TURN_READ_MS);
  };
  const read = () => {
    const typing = editing();
    const w = Math.round(window.innerWidth);
    const layout = Math.round(window.innerHeight);
    if (w !== width) settle();
    if (Math.abs(w - width) > 80) {
      room = restHeight() || layout;
      rest = Math.max(layout, room);
    } else if (!typing) rest = room = layout;
    width = w;
    const f = frameOf(vv, layout, rest, typing, Math.max(window.scrollY, document.documentElement.scrollTop));
    const closing = open && settling !== undefined && closingAt === w;
    const believed = typing ? f.top + f.height <= room + 1 : f.keyboard ? closing : f.top + f.height <= layout + 1;
    valid = f.height > READING_MIN && believed;
    unread = !valid && typing && settling === undefined;
    if (valid) return f;
    return { height: Math.min(layout, room), top: 0, inset: 0, keyboard: typing && open && settling !== undefined };
  };
  const write = () => {
    let f = read();
    if (f.keyboard && (window.scrollY || document.documentElement.scrollTop)) {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      f = read();
    }
    const key = f.height + ":" + f.top + ":" + f.inset + ":" + f.keyboard;
    if (key !== last) {
      last = key;
      const full = !f.keyboard && f.height === Math.round(window.innerHeight) && f.top === 0;
      rootVar("--zr-vv-h", full ? null : f.height + "px");
      rootVar("--zr-vv-top", full ? null : f.top + "px");
      rootVar("--zr-kb", f.inset ? f.inset + "px" : null);
      if (f.keyboard) root.setAttribute("data-keyboard", "");
      else root.removeAttribute("data-keyboard");
    }
    const changed = f.keyboard !== open && Math.abs(vv.scale - 1) <= 0.01;
    if (changed) {
      open = f.keyboard;
      keyboardListeners.forEach((fn) => fn(open));
    }
    if (valid) dismissed = false;
    else if (unread && !open && !dismissed) {
      dismissed = true;
      if (!changed) keyboardListeners.forEach((fn) => fn(false));
    }
  };
  const turned = () => {
    settle();
    write();
  };
  const letGo = () => {
    if (!editing() && open) {
      closingAt = width;
      settle();
    }
    write();
  };
  const wake = () => {
    if (document.visibilityState !== "hidden") write();
  };
  write();
  vv.addEventListener("resize", write);
  vv.addEventListener("scroll", write);
  window.addEventListener("resize", write);
  window.addEventListener("orientationchange", turned);
  window.addEventListener("pageshow", wake);
  document.addEventListener("visibilitychange", wake);
  document.addEventListener("focusin", write);
  document.addEventListener("focusout", letGo);
  return () => {
    document.removeEventListener("focusin", write);
    document.removeEventListener("focusout", letGo);
    vv.removeEventListener("resize", write);
    vv.removeEventListener("scroll", write);
    window.removeEventListener("resize", write);
    window.removeEventListener("orientationchange", turned);
    stopSettling();
    window.removeEventListener("pageshow", wake);
    document.removeEventListener("visibilitychange", wake);
    clear();
    root.removeAttribute("data-keyboard");
  };
}

export function useViewport(on = true): void {
  useEffect(() => (on ? trackViewport() : undefined), [on]);
}
