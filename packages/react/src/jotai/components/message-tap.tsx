import { useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { copyGlyph, glyphs } from "../../index";
import { bootAtom } from "../state/boot";
import { inputSpeechReadyAtom, replayAtom, voiceControlAtom } from "../state/audio";
import { handsFreeAtom, handsFreeLive } from "../state/hands-free";
import type { InputSpeech } from "../audio/types";

export const MESSAGE = ".nodi-prose, .nodi-said";
const SKIP = "a, button, input, textarea, select, summary, label, pre, code, [role=button], [contenteditable], .nodi-turn-head, .nodi-voice, .fw-msg-acts";
export const SLOP_PX = 10;
export const LONG_MS = 500;
const ACK_MS = 1400;
const CLEAR_PX = 8;

export type SourceOf = (turn: number, el: HTMLElement) => string | null;

interface Open {
  readonly el: HTMLElement;
  readonly turn: number;
  readonly reply: boolean;
  readonly running: boolean;
  readonly keyboard: boolean;
  readonly input?: InputSpeech;
}

interface Down {
  readonly x: number;
  readonly y: number;
  readonly at: number;
}

export function tapTarget(target: EventTarget | null, list: HTMLElement): HTMLElement | null {
  if (!(target instanceof Element) || !list.contains(target)) return null;
  if (target.closest(SKIP)) return null;
  const el = target.closest<HTMLElement>(MESSAGE);
  if (!el || !list.contains(el)) return null;
  if (el.matches(".nodi-prose") && !el.hasAttribute("data-settled")) return null;
  return el;
}

export function isTap(down: Down | null, x: number, y: number, at: number, selected: boolean): boolean {
  if (!down || selected) return false;
  return Math.hypot(x - down.x, y - down.y) <= SLOP_PX && at - down.at < LONG_MS;
}

async function clipboardApi(text: string): Promise<boolean> {
  if (!navigator.clipboard?.writeText) return false;
  return navigator.clipboard.writeText(text).then(
    () => true,
    () => false,
  );
}

async function writeClipboard(text: string): Promise<boolean> {
  if (await clipboardApi(text)) return true;
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

const GLIDE_STEP_PX = 18;
const FOLLOW_PX = 2;
const GLIDE_WAIT_MS = 400;
const READER = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

function following(scroller: HTMLElement): boolean {
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= FOLLOW_PX;
}

function glide(scroller: HTMLElement, need: () => number): () => void {
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (still || typeof requestAnimationFrame !== "function") {
    scroller.scrollTop += need();
    return () => {};
  }
  let frame = 0;
  const patience = performance.now() + GLIDE_WAIT_MS;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of READER) window.removeEventListener(type, stop, true);
  };
  const step = () => {
    const left = need();
    if (Math.abs(left) < 1) return stop();
    const now = scroller.scrollTop;
    scroller.scrollTop = now + Math.sign(left) * Math.min(GLIDE_STEP_PX, Math.max(1, Math.abs(left) / 3));
    if (Math.abs(scroller.scrollTop - now) < 0.5 && performance.now() > patience) return stop();
    frame = requestAnimationFrame(step);
  };
  for (const type of READER) window.addEventListener(type, stop, { capture: true, passive: true });
  frame = requestAnimationFrame(step);
  return stop;
}

function selectionIn(list: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return false;
  return list.contains(sel.anchorNode) || list.contains(sel.focusNode);
}

function openOf(el: HTMLElement, keyboard: boolean): Open {
  const turnEl = el.closest<HTMLElement>(".nodi-turn");
  const part = Number(el.dataset.part ?? NaN);
  const input: InputSpeech | undefined = el.matches(".nodi-said") && el.dataset.inputFrom === "0" && Number.isSafeInteger(part) && part >= 0
    ? { source: "input", from: 0, part }
    : undefined;
  return {
    el,
    turn: Number(turnEl?.dataset.turn ?? NaN),
    reply: el.matches(".nodi-prose"),
    running: turnEl?.dataset.state === "open",
    keyboard,
    input,
  };
}

export function MessageTap({ listRef, hostRef, sourceOf }: { listRef: RefObject<HTMLOListElement | null>; hostRef: RefObject<HTMLElement | null>; sourceOf?: SourceOf }) {
  const [open, setOpen] = useState<Open | null>(null);
  const [place, setPlace] = useState<{ top: number; right: number } | null>(null);
  const [ack, setAck] = useState("");
  const down = useRef<Down | null>(null);
  const group = useRef<HTMLDivElement | null>(null);
  const cleared = useRef<Open | null>(null);
  const gliding = useRef<() => void>(() => {});
  const replay = useSetAtom(replayAtom);
  const { audioUrl } = useAtomValue(bootAtom);
  const handsFree = handsFreeLive(useAtomValue(handsFreeAtom).state);
  const inputReady = useAtomValue(inputSpeechReadyAtom);
  const control = useAtomValue(voiceControlAtom);

  useEffect(() => {
    if (open?.input && !handsFree) control?.prepareInput?.();
  }, [open, control, handsFree]);

  const close = useCallback((refocus: boolean) => {
    setOpen((now) => {
      if (refocus && now) now.el.focus({ preventScroll: true });
      return null;
    });
  }, []);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const onDown = (ev: PointerEvent) => {
      down.current = ev.isPrimary && ev.button === 0 ? { x: ev.clientX, y: ev.clientY, at: ev.timeStamp } : null;
    };
    const onClick = (ev: MouseEvent) => {
      if (ev.defaultPrevented || ev.button !== 0) return;
      if (ev.detail > 1) {
        setOpen(null);
        return;
      }
      const el = tapTarget(ev.target, list);
      if (!el) return;
      if (!isTap(down.current, ev.clientX, ev.clientY, ev.timeStamp, selectionIn(list))) return;
      down.current = null;
      setOpen((now) => (now && now.el === el ? null : openOf(el, false)));
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      const el = ev.target instanceof HTMLElement && ev.target.matches(MESSAGE) ? ev.target : null;
      if (!el || !tapTarget(el, list)) return;
      ev.preventDefault();
      setOpen((now) => (now && now.el === el ? null : openOf(el, true)));
    };
    list.addEventListener("pointerdown", onDown, { passive: true });
    list.addEventListener("click", onClick);
    list.addEventListener("keydown", onKey);
    return () => {
      list.removeEventListener("pointerdown", onDown);
      list.removeEventListener("click", onClick);
      list.removeEventListener("keydown", onKey);
    };
  }, [listRef]);

  useEffect(() => {
    if (!open) return;
    open.el.setAttribute("data-msg-open", "");
    open.el.setAttribute("aria-expanded", "true");
    const outside = (ev: PointerEvent) => {
      const t = ev.target;
      if (t instanceof Node && (open.el.contains(t) || group.current?.contains(t))) return;
      setOpen(null);
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") close(group.current?.contains(document.activeElement) ?? false);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key);
    return () => {
      open.el.removeAttribute("data-msg-open");
      open.el.removeAttribute("aria-expanded");
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", key);
    };
  }, [open, close]);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!open || !host) {
      setPlace(null);
      return;
    }
    const measure = () => {
      if (!open.el.isConnected) {
        setOpen(null);
        return;
      }
      const h = host.getBoundingClientRect();
      const r = open.el.getBoundingClientRect();
      setPlace({ top: r.bottom - h.top, right: h.right - r.right });
    };
    measure();
    const watch = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    watch?.observe(open.el);
    watch?.observe(host);
    return () => watch?.disconnect();
  }, [open, hostRef]);

  useEffect(() => {
    if (!open || !place || !group.current || cleared.current === open) return;
    cleared.current = open;
    const actions = group.current;
    const scroller = actions.closest<HTMLElement>("[data-zr-scroll]");
    const need = () => {
      if (!actions.isConnected) return 0;
      const box = actions.getBoundingClientRect();
      const bottom = box.top + (actions.scrollHeight || box.height);
      const cover = document.querySelector<HTMLElement>(".zr-pit")?.getBoundingClientRect().top ?? window.innerHeight;
      const floor = Math.min(window.innerHeight, cover) - CLEAR_PX;
      const ceiling = (document.querySelector<HTMLElement>(".fw-status")?.getBoundingClientRect().bottom ?? 0) + CLEAR_PX;
      return bottom > floor ? bottom - floor : box.top < ceiling ? box.top - ceiling : 0;
    };
    const shift = need();
    if (scroller && (shift > 0 || (shift < 0 && !following(scroller)))) gliding.current = glide(scroller, need);
    if (open.keyboard) group.current.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [open, place]);

  useEffect(
    () => () => {
      gliding.current();
      gliding.current = () => {};
    },
    [open],
  );

  useEffect(() => {
    if (!ack) return;
    const id = setTimeout(() => setAck(""), ACK_MS);
    return () => clearTimeout(id);
  }, [ack]);

  const copy = async () => {
    if (!open) return;
    const text = Number.isFinite(open.turn) ? sourceOf?.(open.turn, open.el) : null;
    if (text === null || text === undefined) {
      setAck("Could not copy");
      return;
    }
    const ok = await writeClipboard(text);
    setAck(ok ? "Copied" : "Could not copy");
  };

  const read = () => {
    if (!open || !Number.isFinite(open.turn)) return;
    replay(open.turn, open.input);
    close(open.keyboard);
  };

  const readable = audioUrl && open && (open.reply ? !open.running : !!open.input);
  const readLabel = open?.input ? "Read this message aloud" : "Read the reply aloud";
  const disabled = handsFree || (!!open?.input && !inputReady);
  const readTitle = handsFree ? "Hands-free speaks replies while it is on" : open?.input && !inputReady ? "This server cannot read your message aloud yet" : readLabel;
  return (
    <>
      {open && place && (
        <div ref={group} className="fw-msg-acts" data-open="" style={{ top: place.top + "px", right: place.right + "px" }} role="group" aria-label="Message actions">
          {readable && (
            <button type="button" className="fw-msg-act" data-action="read" aria-label={readLabel} title={readTitle} disabled={disabled} onClick={read}>
              <span className="fw-msg-glyph" aria-hidden="true">
                {glyphs["audio.play"]}
              </span>
            </button>
          )}
          {ack && <span className="fw-msg-said">{ack}</span>}
          <button type="button" className="fw-msg-act" data-action="copy" aria-label="Copy text" title="Copy text" onClick={() => void copy()}>
            <span className="fw-msg-glyph" aria-hidden="true">
              {copyGlyph}
            </span>
          </button>
        </div>
      )}
      <p className="fw-msg-ack" role="status" aria-live="polite">
        {ack}
      </p>
    </>
  );
}
