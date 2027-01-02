import { onKeyboard } from "zanni-react";
import { logEvent } from "zanni-react/jotai";
import { measureValues, phoneValues } from "./events";
import { boxOf, focusName, keyboardOpen, readPhone, viewNow } from "./reading";

export const SETTLE_MS = 3000;
export const SAME_MS = 500;
export const STANDS_MS = 250;
export const KEYBOARD_WAIT_MS = 2500;
export const LOST_MS = 1500;
export const LOOK_MS = 100;
const MEASURES_MOST = 8;
const KEYBOARDS_MOST = 30;

const BOX = ".zr-pit-head .zr-input";

const route = (): string => document.querySelector(".fw")?.getAttribute("data-route") ?? "";

function frame(): string {
  const v = viewNow();
  const c = boxOf(".zr-pit-head");
  return [innerWidth, innerHeight, v?.height, v?.top, c?.top, c?.bottom].join(":");
}

function fromEnd(): number | undefined {
  const s = document.querySelector("[data-zr-scroll]");
  return s ? Math.round(s.scrollHeight - s.clientHeight - s.scrollTop) : undefined;
}

function measures() {
  let left = MEASURES_MOST;
  let wanted: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const begin = () => {
    clearTimeout(timer);
    let was = "";
    const look = () => {
      timer = undefined;
      if (!wanted || keyboardOpen() || document.visibilityState === "hidden") return;
      const now = frame();
      if (now !== was) {
        was = now;
        timer = setTimeout(look, SAME_MS);
        return;
      }
      const why = wanted;
      wanted = undefined;
      left -= 1;
      logEvent("INFO", "phone.measure", measureValues(why, route(), readPhone()));
    };
    timer = setTimeout(look, SETTLE_MS);
  };
  const ask = (why: string) => {
    if (left <= 0) return;
    wanted = why;
    begin();
  };
  const resume = () => {
    if (wanted && timer === undefined && document.visibilityState !== "hidden") begin();
  };
  document.addEventListener("visibilitychange", resume);
  const stop = () => {
    left = 0;
    wanted = undefined;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", resume);
  };
  return { ask, resume, waits: () => wanted !== undefined, stop };
}

interface Tap {
  readonly at: number;
  readonly fromEnd: number | undefined;
  readonly height: number;
}

function keyboards(onGone: () => void): () => void {
  let left = KEYBOARDS_MOST;
  let tap: Tap | undefined;
  let stop: (() => void) | undefined;

  const begin = (box: Element, since: Tap) => {
    stop?.();
    if (left <= 0) return;
    left -= 1;
    let last = frame();
    let changedAt = performance.now();
    let openAt: number | undefined;
    let told = false;
    let guarded = true;
    const ms = (at: number) => Math.round(at - since.at);
    const end = () => {
      clearInterval(every);
      box.removeEventListener("blur", blurred);
      document.removeEventListener("pointerdown", elsewhere, true);
      document.removeEventListener("keydown", entered, true);
      stop = undefined;
    };
    const tell = (stood: boolean) => {
      told = true;
      const v = viewNow();
      const c = boxOf(".zr-pit-head");
      const seen = v && Math.min(v.top + v.height, innerHeight);
      logEvent("INFO", "phone.keyboard", phoneValues({
        stood,
        kb: keyboardOpen(),
        scroll_y: Math.round(scrollY),
        open_ms: openAt && ms(openAt),
        stands_ms: stood ? ms(changedAt) : undefined,
        kb_h: v && Math.round(since.height - v.height),
        inner_h: innerHeight,
        view_h: v?.height,
        view_top: v?.top,
        composer_bottom: c?.bottom,
        composer_under: c && seen !== undefined ? Math.round(c.bottom - seen) : undefined,
        from_end_before: since.fromEnd,
        from_end: fromEnd(),
      }));
    };
    const lost = (to: string) => {
      end();
      if (document.visibilityState === "hidden") return;
      logEvent("WARN", "phone.keyboard_lost", phoneValues({
        ms: ms(performance.now()),
        taker: to,
        opened: openAt !== undefined,
        open_ms: openAt && ms(openAt),
        view_h: viewNow()?.height,
        view_top: viewNow()?.top,
      }));
    };
    const taker = (el: Element | null) => (box.isConnected ? focusName(el) : "removed");
    const blurred = (ev: Event) => {
      if (!guarded || performance.now() - since.at > LOST_MS) return end();
      const to = (ev as FocusEvent).relatedTarget;
      queueMicrotask(() => lost(taker(to instanceof Element ? to : document.activeElement)));
    };
    const elsewhere = (ev: Event) => {
      if (!(ev.target instanceof Node) || !box.contains(ev.target)) guarded = false;
    };
    const entered = (ev: KeyboardEvent) => {
      if (ev.key === "Enter" || ev.key === "Escape" || ev.key === "Tab") guarded = false;
    };
    const look = () => {
      const now = performance.now();
      if (document.activeElement !== box) {
        if (guarded && now - since.at <= LOST_MS + LOOK_MS) {
          return lost(taker(document.activeElement));
        }
        return end();
      }
      const f = frame();
      if (f !== last) {
        last = f;
        changedAt = now;
      }
      if (openAt === undefined && keyboardOpen()) openAt = now;
      if (!told && openAt !== undefined && now - changedAt >= STANDS_MS) tell(true);
      if (!told && now - since.at >= KEYBOARD_WAIT_MS) tell(false);
      if (told && now - since.at > LOST_MS) end();
    };
    const every = setInterval(look, LOOK_MS);
    box.addEventListener("blur", blurred);
    document.addEventListener("pointerdown", elsewhere, true);
    document.addEventListener("keydown", entered, true);
    stop = end;
  };

  const now = (): Tap => ({
    at: performance.now(), fromEnd: fromEnd(), height: viewNow()?.height ?? innerHeight,
  });
  const pressed = (ev: Event) => {
    const on = ev.target instanceof Element && ev.target.closest(BOX);
    tap = on && document.activeElement !== on ? now() : undefined;
  };
  const focused = (ev: FocusEvent) => {
    if (!(ev.target instanceof Element) || !ev.target.matches(BOX)) return;
    begin(ev.target, tap ?? now());
    tap = undefined;
  };
  let wasOpen = keyboardOpen();
  const off = onKeyboard((open) => {
    if (wasOpen && !open) onGone();
    wasOpen = open;
  });
  document.addEventListener("pointerdown", pressed, true);
  document.addEventListener("focusin", focused);
  return () => {
    stop?.();
    off();
    document.removeEventListener("pointerdown", pressed, true);
    document.removeEventListener("focusin", focused);
  };
}

export function watchPhone(): () => void {
  const measured = measures();
  measured.ask("load");
  let afterKeyboard = false;
  const endKeyboards = keyboards(() => {
    if (measured.waits()) return measured.resume();
    if (afterKeyboard) return;
    afterKeyboard = true;
    measured.ask("keyboard_gone");
  });
  const upright = matchMedia("(orientation: portrait)");
  const turned = () => measured.ask("turn");
  upright.addEventListener("change", turned);
  const end = () => {
    measured.stop();
    endKeyboards();
    upright.removeEventListener("change", turned);
    window.removeEventListener("pagehide", end);
  };
  window.addEventListener("pagehide", end);
  return end;
}
