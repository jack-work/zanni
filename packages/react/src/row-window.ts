import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export const ROW_WINDOW_FROM = 400;

const OVERSCAN = 40;

export interface Span {
  readonly from: number;
  readonly to: number;
}

export function spanAround(at: number, count: number, n: number): Span {
  const from = Math.max(0, Math.min(at - OVERSCAN, n - count));
  return { from, to: Math.min(n, from + count) };
}

function scroller(list: HTMLElement): HTMLElement | undefined {
  for (let p = list.parentElement; p; p = p.parentElement) {
    if (p.scrollHeight > p.clientHeight && /(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
  }
  return undefined;
}

export function spanSeen(list: HTMLElement, rowHeight: number, n: number): Span {
  const pane = scroller(list);
  const box = list.getBoundingClientRect();
  const view = pane ? pane.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
  const top = Math.max(0, view.top - box.top);
  const bottom = Math.max(top, view.bottom - box.top);
  const from = Math.max(0, Math.floor(top / rowHeight) - OVERSCAN);
  return { from: Math.min(from, n), to: Math.min(n, Math.ceil(bottom / rowHeight) + OVERSCAN) };
}

export interface RowWindow {
  readonly windowed: boolean;
  readonly shown: Span;
  readonly rowHeight: number;
  readonly reveal: (at: number | undefined) => boolean;
}

export function useRowWindow(list: RefObject<HTMLElement | null>, n: number, rowSelector: string, rowGuess: number): RowWindow {
  const windowed = n > ROW_WINDOW_FROM;
  const rowHeight = useRef(rowGuess);
  const [span, setSpan] = useState<Span>({ from: 0, to: 2 * OVERSCAN });
  const shown: Span = windowed ? { from: Math.min(span.from, n), to: Math.min(span.to, n) } : { from: 0, to: n };

  useLayoutEffect(() => {
    if (!windowed) return;
    const el = list.current;
    if (!el) return;
    const look = (): void => {
      const drawn = el.querySelectorAll<HTMLElement>(rowSelector);
      if (drawn.length > 0) {
        let sum = 0;
        for (const r of drawn) sum += r.offsetHeight;
        if (sum > 0) rowHeight.current = sum / drawn.length;
      }
      const next = spanSeen(el, rowHeight.current, n);
      setSpan((s) => (s.from === next.from && s.to === next.to ? s : next));
    };
    look();
    const frame = { id: 0 };
    const soon = (): void => {
      if (frame.id) return;
      frame.id = requestAnimationFrame(() => {
        frame.id = 0;
        look();
      });
    };
    window.addEventListener("scroll", soon, { capture: true, passive: true });
    window.addEventListener("resize", soon);
    return () => {
      cancelAnimationFrame(frame.id);
      window.removeEventListener("scroll", soon, { capture: true });
      window.removeEventListener("resize", soon);
    };
  }, [windowed, n]);

  const reveal = (at: number | undefined): boolean => {
    if (!windowed || at === undefined || at < 0 || (at >= shown.from && at < shown.to)) return false;
    setSpan(spanAround(at, Math.max(shown.to - shown.from, 2 * OVERSCAN), n));
    return true;
  };

  return { windowed, shown, rowHeight: rowHeight.current, reveal };
}
