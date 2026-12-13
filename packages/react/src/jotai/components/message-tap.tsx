import { useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { copyGlyph, glyphs } from "../../index";
import { replayAtom } from "../state/audio";
import { handsFreeAtom, handsFreeLive } from "../state/hands-free";

export const MESSAGE = ".nodi-prose, .nodi-said";
const SKIP = "a, button, input, textarea, select, summary, label, [role=button], [contenteditable], .nodi-turn-head, .nodi-voice, .fw-msg-acts";
export const SLOP_PX = 10;
export const LONG_MS = 500;
const ACK_MS = 1400;

interface Open {
  readonly el: HTMLElement;
  readonly turn: number;
  readonly reply: boolean;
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

export function messageText(el: HTMLElement): string {
  const body = el.querySelector<HTMLElement>(".nodi-text, .nodi-said-text") ?? el;
  return (body.innerText ?? body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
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

function selectionIn(list: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return false;
  return list.contains(sel.anchorNode) || list.contains(sel.focusNode);
}

function turnOf(el: HTMLElement): number {
  return Number(el.closest<HTMLElement>(".nodi-turn")?.dataset.turn ?? NaN);
}

export function MessageTap({ listRef, hostRef }: { listRef: RefObject<HTMLOListElement | null>; hostRef: RefObject<HTMLElement | null> }) {
  const [open, setOpen] = useState<Open | null>(null);
  const [place, setPlace] = useState<{ top: number; right: number } | null>(null);
  const [ack, setAck] = useState("");
  const down = useRef<Down | null>(null);
  const replay = useSetAtom(replayAtom);
  const handsFree = handsFreeLive(useAtomValue(handsFreeAtom).state);

  const close = useCallback(() => setOpen(null), []);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const onDown = (ev: PointerEvent) => {
      down.current = ev.isPrimary && ev.button === 0 ? { x: ev.clientX, y: ev.clientY, at: ev.timeStamp } : null;
    };
    const onClick = (ev: MouseEvent) => {
      if (ev.defaultPrevented || ev.button !== 0 || ev.detail > 1) return;
      const el = tapTarget(ev.target, list);
      if (!el) return;
      if (!isTap(down.current, ev.clientX, ev.clientY, ev.timeStamp, selectionIn(list))) return;
      down.current = null;
      setOpen((now) => (now && now.el === el ? null : { el, turn: turnOf(el), reply: el.matches(".nodi-prose") }));
    };
    list.addEventListener("pointerdown", onDown, { passive: true });
    list.addEventListener("click", onClick);
    return () => {
      list.removeEventListener("pointerdown", onDown);
      list.removeEventListener("click", onClick);
    };
  }, [listRef]);

  useEffect(() => {
    if (!open) return;
    open.el.setAttribute("data-msg-open", "");
    const outside = (ev: PointerEvent) => {
      const t = ev.target;
      if (t instanceof Node && (open.el.contains(t) || hostRef.current?.querySelector(".fw-msg-acts")?.contains(t))) return;
      setOpen(null);
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setOpen(null);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key);
    return () => {
      open.el.removeAttribute("data-msg-open");
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", key);
    };
  }, [open, hostRef]);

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
    if (!ack) return;
    const id = setTimeout(() => setAck(""), ACK_MS);
    return () => clearTimeout(id);
  }, [ack]);

  const copy = async () => {
    if (!open) return;
    const ok = await writeClipboard(messageText(open.el));
    setAck(ok ? "Copied" : "Could not copy");
  };

  const read = () => {
    if (!open || !Number.isFinite(open.turn)) return;
    replay(open.turn);
    close();
  };

  return (
    <>
      {open && place && (
        <div className="fw-msg-acts" data-open="" style={{ top: place.top + "px", right: place.right + "px" }} role="group" aria-label="Message actions">
          {open.reply && (
            <button type="button" className="fw-msg-act" data-action="read" aria-label="Read aloud" title={handsFree ? "Hands-free speaks replies while it is on" : "Read aloud"} disabled={handsFree} onClick={read}>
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
