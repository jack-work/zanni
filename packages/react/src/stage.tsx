import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { onTopDialog } from "./dialog";
import { useMedia } from "./lib/media";
import { useLinger } from "./motion";
import { useViewport } from "./viewport";

export interface StageProps {
  readonly framed?: boolean;
  readonly canvas: ReactNode;
  readonly bar?: ReactNode;
  readonly pane?: ReactNode;
  readonly paneTitle?: ReactNode;
  readonly paneKey?: string;
  readonly paneLabel?: string;
  readonly drawer?: ReactNode;
  readonly drawerTitle?: ReactNode;
  readonly onClosePane?: () => void;
  readonly storage?: string;
  readonly paneWidth?: number;
  readonly className?: string;
}

export type StageSnap = "closed" | "half" | "full";

export const STAGE_NARROW = "(max-width: 699px), (max-width: 899px) and (orientation: portrait)";
export const STAGE_PANE = { rest: 380, min: 280, canvas: 280, step: 24 } as const;
export const STAGE_DRAWER = { rest: 260, min: 96, canvas: 120, step: 24 } as const;
export const STAGE_LEAVE_MS = 220;
const SLOP = 8;
const FLICK = 0.5;

export function clampStage(size: number, room: number, limits: { min: number; canvas: number }): number {
  return Math.round(Math.max(limits.min, Math.min(size, room - limits.canvas)));
}

export function settleStage(height: number, velocity: number, room: number, from: StageSnap): StageSnap {
  if (velocity > FLICK) return from === "full" && height > room / 2 ? "half" : "closed";
  if (velocity < -FLICK) return "full";
  if (height < room * 0.3) return "closed";
  return height > room * 0.72 ? "full" : "half";
}

function remembered(key: string, rest: number): number {
  try {
    const kept = Number(localStorage.getItem(key));
    return Number.isFinite(kept) && kept > 0 ? kept : rest;
  } catch {
    return rest;
  }
}

function remember(key: string, size: number): void {
  try {
    localStorage.setItem(key, String(size));
  } catch {
    return;
  }
}

function useSize(key: string, rest: number): [number, (size: number, keep: boolean) => void] {
  const [size, setSize] = useState(() => remembered(key, rest));
  const set = useCallback(
    (next: number, keep: boolean) => {
      setSize(next);
      if (keep) remember(key, next);
    },
    [key],
  );
  return [size, set];
}

function editable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName ?? ""));
}

interface Pull {
  readonly move: (dx: number, dy: number) => void;
  readonly end: (moved: boolean, velocity: number) => void;
}

function followPointer(ev: ReactPointerEvent<HTMLElement>, pull: Pull): void {
  if (ev.button !== 0 || !ev.isPrimary) return;
  const el = ev.currentTarget;
  const { pointerId, clientX, clientY } = ev;
  let moved = false;
  let last = { y: clientY, t: ev.timeStamp };
  let velocity = 0;
  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    if (!moved && Math.hypot(e.clientX - clientX, e.clientY - clientY) < SLOP) return;
    if (!moved) el.setPointerCapture?.(pointerId);
    moved = true;
    const dt = e.timeStamp - last.t;
    if (dt > 0) velocity = velocity * 0.4 + ((e.clientY - last.y) / dt) * 0.6;
    last = { y: e.clientY, t: e.timeStamp };
    pull.move(e.clientX - clientX, e.clientY - clientY);
  };
  const end = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    pull.end(moved, e.type === "pointerup" && e.timeStamp - last.t < 80 ? velocity : 0);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
}

export function Stage({ bar, canvas, pane, paneTitle, paneKey, paneLabel, drawer, drawerTitle = "More", onClosePane, storage = "zr-stage", paneWidth = STAGE_PANE.rest, className, framed = false }: StageProps) {
  useViewport(!framed);
  const narrow = useMedia(STAGE_NARROW);
  const stage = useRef<HTMLDivElement | null>(null);
  const paneEl = useRef<HTMLElement | null>(null);
  const drawerEl = useRef<HTMLElement | null>(null);
  const [width, setWidth] = useSize(storage + ".pane", paneWidth);
  const [height, setHeight] = useSize(storage + ".drawer", STAGE_DRAWER.rest);
  const [drawn, setDrawn] = useState(false);
  const [sizing, setSizing] = useState(false);
  const [snap, setSnap] = useState<Exclude<StageSnap, "closed">>("half");

  const open = pane !== undefined && pane !== null && pane !== false;
  const linger = useLinger(open && narrow, STAGE_LEAVE_MS);
  const leaving = narrow && linger.leaving;
  const shown = open || leaving;
  const last = useRef<{ pane: ReactNode; title: ReactNode }>({ pane: null, title: null });
  if (open) last.current = { pane, title: paneTitle };
  const hasDrawer = drawer !== undefined && drawer !== null && drawer !== false;

  const close = useRef(onClosePane);
  close.current = onClosePane;
  const drawnNow = useRef(drawn);
  drawnNow.current = drawn;

  const outside = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const seen = (e: FocusEvent) => {
      const el = e.target as HTMLElement;
      if (!paneEl.current?.contains(el)) outside.current = el;
    };
    document.addEventListener("focusin", seen);
    return () => document.removeEventListener("focusin", seen);
  }, []);

  const held = useRef(false);
  const readFocus = () => {
    held.current = !!paneEl.current?.contains(document.activeElement);
  };
  const giveBack = () => {
    const back = outside.current;
    if (back?.isConnected) back.focus({ preventScroll: true });
  };
  const closePane = useCallback(() => {
    readFocus();
    close.current?.();
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      if (held.current) giveBack();
      held.current = false;
      return;
    }
    setSnap("half");
    const from = document.activeElement as HTMLElement | null;
    if (from && stage.current?.contains(from) && from.matches(":focus-visible") && !editable(from)) paneEl.current?.focus({ preventScroll: true });
  }, [open]);

  const page = paneKey ?? (typeof paneTitle === "string" ? paneTitle : undefined);
  const body = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [page]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || !stage.current || !onTopDialog(stage.current)) return;
      const within = e.target as Node;
      if (editable(e.target)) {
        if (paneEl.current?.contains(within)) paneEl.current.focus({ preventScroll: true });
        return;
      }
      if (drawnNow.current && drawerEl.current?.contains(within)) return setDrawn(false);
      if (open) closePane();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, closePane]);

  const room = () => stage.current?.getBoundingClientRect() ?? { width: window.innerWidth, height: window.innerHeight };

  const pullEdge = (ev: ReactPointerEvent<HTMLElement>) => {
    const from = paneEl.current?.offsetWidth ?? width;
    const most = room().width;
    let now = from;
    ev.preventDefault();
    setSizing(true);
    followPointer(ev, {
      move: (dx) => setWidth((now = clampStage(from - dx, most, STAGE_PANE)), false),
      end: (moved) => {
        setSizing(false);
        if (moved) setWidth(now, true);
      },
    });
  };
  const edgeKey = (ev: KeyboardEvent) => {
    const by = ev.key === "ArrowLeft" ? STAGE_PANE.step : ev.key === "ArrowRight" ? -STAGE_PANE.step : 0;
    if (!by) return;
    ev.preventDefault();
    setWidth(clampStage((paneEl.current?.offsetWidth ?? width) + by, room().width, STAGE_PANE), true);
  };

  const pulled = useRef(false);
  const pullDrawer = (ev: ReactPointerEvent<HTMLElement>) => {
    const from = drawn ? height : 0;
    const most = room().height;
    let raw = from;
    pulled.current = false;
    followPointer(ev, {
      move: (_, dy) => {
        pulled.current = true;
        raw = from - dy;
        setSizing(true);
        setDrawn(raw > STAGE_DRAWER.min / 2);
        setHeight(clampStage(raw, most, STAGE_DRAWER), false);
      },
      end: (moved) => {
        setSizing(false);
        setTimeout(() => (pulled.current = false), 0);
        if (moved && raw > STAGE_DRAWER.min / 2) setHeight(clampStage(raw, most, STAGE_DRAWER), true);
      },
    });
  };
  const tapDrawer = () => {
    if (!pulled.current) setDrawn(!drawn);
  };
  const drawerKey = (ev: KeyboardEvent) => {
    const by = ev.key === "ArrowUp" ? STAGE_DRAWER.step : ev.key === "ArrowDown" ? -STAGE_DRAWER.step : 0;
    if (!by || !drawn) return;
    ev.preventDefault();
    setHeight(clampStage(height + by, room().height, STAGE_DRAWER), true);
  };

  const snapNow = useRef(snap);
  snapNow.current = snap;
  const stretch = useCallback((px: number) => {
    const el = paneEl.current;
    if (!el) return;
    el.setAttribute("data-pulled", "");
    el.style.height = Math.max(0, px) + "px";
  }, []);
  const letGo = useCallback(
    (px: number, velocity: number) => {
      const el = paneEl.current;
      const next = settleStage(px, velocity, stage.current?.clientHeight ?? window.innerHeight, snapNow.current);
      if (next === "closed") {
        el?.removeAttribute("data-pulled");
        closePane();
        return;
      }
      setSnap(next);
      el?.removeAttribute("data-pulled");
      el?.style.removeProperty("height");
    },
    [closePane],
  );

  const pullSheet = (ev: ReactPointerEvent<HTMLElement>) => {
    if (!narrow || (ev.target as Element).closest("[data-stage-close]")) return;
    const from = paneEl.current?.offsetHeight ?? 0;
    const most = (stage.current?.clientHeight ?? 0) - 8;
    let now = from;
    followPointer(ev, {
      move: (_, dy) => stretch((now = Math.min(most, from - dy))),
      end: (moved, velocity) => {
        if (moved) letGo(now, velocity);
      },
    });
  };

  useEffect(() => {
    const el = body.current;
    if (!el || !narrow || !open) return;
    let from: { x: number; y: number; height: number } | null = null;
    let taken = false;
    let now = 0;
    let velocity = 0;
    let seen = { y: 0, t: 0 };
    const start = (e: TouchEvent) => {
      const p = e.touches[0];
      from = p && e.touches.length === 1 && el.scrollTop <= 0 && !editable(document.activeElement) ? { x: p.clientX, y: p.clientY, height: paneEl.current?.offsetHeight ?? 0 } : null;
      taken = false;
      velocity = 0;
      if (p) seen = { y: p.clientY, t: e.timeStamp };
    };
    const move = (e: TouchEvent) => {
      const p = e.touches[0];
      if (!from || !p) return;
      const dx = p.clientX - from.x;
      const dy = p.clientY - from.y;
      if (!taken) {
        if (Math.hypot(dx, dy) < SLOP) return;
        if (Math.abs(dx) > Math.abs(dy) || (dy < 0 && snapNow.current === "full")) {
          from = null;
          return;
        }
        taken = true;
      }
      if (e.cancelable) e.preventDefault();
      const dt = e.timeStamp - seen.t;
      if (dt > 0) velocity = velocity * 0.4 + ((p.clientY - seen.y) / dt) * 0.6;
      seen = { y: p.clientY, t: e.timeStamp };
      now = Math.min((stage.current?.clientHeight ?? 0) - 8, from.height - dy);
      stretch(now);
    };
    const end = (e: TouchEvent) => {
      if (taken) letGo(now, e.type === "touchend" && e.timeStamp - seen.t < 80 ? velocity : 0);
      from = null;
      taken = false;
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [narrow, open, stretch, letGo]);

  useLayoutEffect(() => {
    if (narrow && !open) return;
    paneEl.current?.style.removeProperty("height");
    paneEl.current?.removeAttribute("data-pulled");
  }, [narrow, open]);

  const label = paneLabel ?? (typeof last.current.title === "string" ? last.current.title : "Details");
  const vars = { "--zr-stage-pane": width + "px", "--zr-stage-drawer": height + "px" } as CSSProperties;

  return (
    <div
      ref={stage}
      data-framed={framed ? "" : undefined}
      className={["zr-stage", className].filter(Boolean).join(" ")}
      data-narrow={narrow ? "" : undefined}
      data-pane={open ? (narrow ? snap : "side") : undefined}
      data-sizing={sizing ? "" : undefined}
      style={vars}
    >
      {bar && <header className="zr-stage-bar">{bar}</header>}
      <main className="zr-stage-canvas">{canvas}</main>
      {hasDrawer && (
        <section ref={drawerEl} className="zr-stage-drawer" data-open={drawn ? "" : undefined} aria-label={typeof drawerTitle === "string" ? drawerTitle : "Drawer"}>
          <button type="button" className="zr-stage-drawer-bar" aria-expanded={drawn} onPointerDown={pullDrawer} onClick={tapDrawer} onKeyDown={drawerKey}>
            <span className="zr-stage-drawer-title">{drawerTitle}</span>
            <span className="zr-stage-chevron" aria-hidden="true" />
          </button>
          {drawn && <div className="zr-stage-drawer-body">{drawer}</div>}
        </section>
      )}
      {shown && (
        <aside ref={paneEl} className="zr-stage-pane" tabIndex={-1} aria-label={label} data-leaving={leaving ? "" : undefined}>
          {!narrow && (
            <div
              className="zr-stage-edge"
              role="separator"
              aria-orientation="vertical"
              aria-label="Width of the details"
              aria-valuenow={width}
              aria-valuemin={STAGE_PANE.min}
              tabIndex={0}
              onPointerDown={pullEdge}
              onKeyDown={edgeKey}
              onDoubleClick={() => setWidth(paneWidth, true)}
            />
          )}
          <div className="zr-stage-head" onPointerDown={pullSheet}>
            {narrow && <button type="button" className="zr-stage-grip" aria-label={snap === "half" ? "Show all of the details" : "Show half of the details"} onClick={() => setSnap(snap === "half" ? "full" : "half")} />}
            <div className="zr-stage-title">{last.current.title}</div>
            <button type="button" className="zr-stage-close" data-stage-close="" aria-label="Close the details" title="Close (Esc)" onClick={closePane} />
          </div>
          <div ref={body} className="zr-stage-body" onFocus={(ev) => narrow && editable(ev.target) && setSnap("full")}>
            {last.current.pane}
          </div>
        </aside>
      )}
    </div>
  );
}
