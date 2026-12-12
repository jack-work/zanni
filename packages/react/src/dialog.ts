import { useEffect, useRef, type RefObject } from "react";

export const SKIP = ":not([data-skip-autofocus])";

export const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])';

export interface DialogOptions {
  active?: boolean;
  trap?: boolean;
  bodySelector?: string;
  typing?: boolean;
  root?: boolean;
  autofocus?: () => boolean;
}

function editable(t: EventTarget | null): boolean {
  const n = t as HTMLElement | null;
  return !!n && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));
}

const open: { el: HTMLElement | null }[] = [];

export function onTopDialog(node: Node): boolean {
  const top = open[open.length - 1];
  return !top?.el || top.el.contains(node);
}

export function useDialog(root: RefObject<HTMLElement | null>, onClose: () => void, options: DialogOptions = {}): void {
  const { active = true, trap = true, bodySelector = ".zr-sheet-body", typing = true, root: focusRoot = false } = options;
  const close = useRef(onClose);
  close.current = onClose;
  const autofocus = useRef(options.autofocus);
  autofocus.current = options.autofocus;
  const trapping = useRef(trap);
  trapping.current = trap;

  useEffect(() => {
    if (!active) return;
    const before = document.activeElement as HTMLElement | null;
    const el = root.current;
    const target = focusRoot ? el : el?.querySelector<HTMLElement>("[data-autofocus]") ?? el?.querySelector<HTMLElement>(FOCUSABLE.split(", ").map((f) => bodySelector + " " + f + SKIP).join(", ")) ?? el?.querySelector<HTMLElement>(FOCUSABLE);
    if (autofocus.current?.() ?? true) target?.focus({ preventScroll: true });
    const self = { el };
    open.push(self);
    const onKey = (ev: KeyboardEvent) => {
      if (open[open.length - 1] !== self) return;
      if (ev.key === "Escape") {
        if (ev.defaultPrevented || ev.isComposing || ev.keyCode === 229 || (!typing && editable(ev.target))) return;
        close.current();
        return;
      }
      if (!trapping.current || ev.key !== "Tab" || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const end = items[items.length - 1];
      if (!first || !end) return;
      if (!el.contains(document.activeElement)) {
        ev.preventDefault();
        first.focus();
      } else if (ev.shiftKey && document.activeElement === first) {
        ev.preventDefault();
        end.focus();
      } else if (!ev.shiftKey && document.activeElement === end) {
        ev.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      open.splice(open.indexOf(self), 1);
      before?.focus?.({ preventScroll: true });
    };
  }, [active, bodySelector, typing, focusRoot, root]);

  useEffect(() => {
    if (!active || !trap) return;
    const el = root.current;
    if (!el || el.contains(document.activeElement)) return;
    el.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
  }, [active, trap, root]);
}
