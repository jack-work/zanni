import { useEffect, type RefObject } from "react";

const KEYBOARD_MS = 350;
const CLEAR = 12;

function scrollerOf(el: Element): Element | undefined {
  for (let at = el.parentElement; at; at = at.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  }
  return undefined;
}

export function bringAboveKeyboard(el: HTMLElement): void {
  const seen = window.visualViewport;
  const pane = scrollerOf(el)?.getBoundingClientRect().bottom ?? window.innerHeight;
  const covered = seen ? Math.max(0, Math.round(pane - seen.offsetTop - seen.height)) : 0;
  el.style.marginBottom = covered > 0 ? covered + "px" : "";
  el.style.scrollMarginBottom = covered + CLEAR + "px";
  el.scrollIntoView?.({ block: "nearest" });
}

export function useAboveKeyboard(
  box: RefObject<HTMLElement | null>,
  on: boolean,
  deps: readonly unknown[],
): void {
  useEffect(() => {
    if (!on) return;
    const bring = () => box.current && bringAboveKeyboard(box.current);
    bring();
    const clock = setTimeout(bring, KEYBOARD_MS);
    window.visualViewport?.addEventListener("resize", bring);
    return () => {
      clearTimeout(clock);
      window.visualViewport?.removeEventListener("resize", bring);
    };
  }, [on, ...deps]);
}
