import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { TreeItem, TreeSnapshot, TreeSource } from "./tree-source";

export interface Fresh {
  readonly kind: "new" | "changed";
  readonly turn: number;
}

export type FreshRows = ReadonlyMap<string, Fresh>;

export const FRESH_MS = 2600;
const TAP_MS = 350;
const SCROLL_MS = 200;
const HELD_MAX_MS = 4000;
const MANY = 8;
const NONE: FreshRows = new Map();

const faceOf = (n: TreeItem): string => JSON.stringify([n.title, n.state, n.tags, n.who, n.fault]);

export function freshOf(before: TreeSnapshot, now: TreeSnapshot): FreshRows {
  if (before.standing === "loading" || before.nodes.length === 0) return NONE;
  const known = new Map(before.nodes.map((n) => [n.id, n]));
  const fresh = new Map<string, Fresh>();
  let turn = 0;
  for (const n of now.nodes) {
    const was = known.get(n.id);
    if (!was) fresh.set(n.id, { kind: "new", turn: turn++ });
    else if (was !== n && faceOf(was) !== faceOf(n)) fresh.set(n.id, { kind: "changed", turn: 0 });
  }
  return fresh.size > MANY && fresh.size * 2 > now.nodes.length ? NONE : fresh;
}

const sameShot = (a: TreeSnapshot, b: TreeSnapshot): boolean => a.nodes === b.nodes && a.standing === b.standing && a.left === b.left && a.plan === b.plan;

const rowsIn = (box: HTMLElement | null): HTMLElement[] => [...(box?.querySelectorAll<HTMLElement>(".zr-tree-row") ?? [])];

function paneOf(box: HTMLElement): Element {
  for (let p = box.parentElement; p; p = p.parentElement) {
    if (p !== document.body && p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
  return document.scrollingElement ?? document.documentElement;
}

interface Held {
  readonly id: string;
  readonly top: number;
}

function heldRow(box: HTMLElement | null, inset: number): Held | undefined {
  const rows = rowsIn(box);
  const at = rows.findIndex((r) => r.getBoundingClientRect().bottom > inset);
  const row = rows[at];
  return at > 0 && row?.dataset.id !== undefined ? { id: row.dataset.id, top: row.getBoundingClientRect().top } : undefined;
}

export function useCalmTree(source: TreeSource, box: RefObject<HTMLElement | null>, inset: number, quietMs: number = TAP_MS): { shot: TreeSnapshot; fresh: FreshRows } {
  const [state, setState] = useState(() => ({ source, shot: source.snapshot(), fresh: NONE }));
  const latest = useRef(state);
  latest.current = state;
  const held = useRef<Held | undefined>(undefined);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let fade: ReturnType<typeof setTimeout> | undefined;
    let downAt = 0;
    let quietAt = 0;
    const take = () => {
      timer = undefined;
      const now = Date.now();
      const wait = downAt && now - downAt < Math.max(HELD_MAX_MS, 20 * quietMs) ? SCROLL_MS : quietAt - now;
      if (wait > 0) {
        timer = setTimeout(take, wait);
        return;
      }
      const shot = source.snapshot();
      const was = latest.current;
      if (was.source === source && sameShot(was.shot, shot)) return;
      held.current = heldRow(box.current, inset);
      const fresh = was.source === source ? freshOf(was.shot, shot) : NONE;
      setState({ source, shot, fresh });
      clearTimeout(fade);
      fade = setTimeout(() => setState((s) => (s.fresh.size === 0 ? s : { ...s, fresh: NONE })), FRESH_MS);
    };
    const changed = () => {
      if (timer === undefined) take();
    };
    const down = (e: Event) => {
      if (box.current?.contains(e.target as Node)) downAt = Date.now();
    };
    const up = () => {
      if (downAt) quietAt = Date.now() + quietMs;
      downAt = 0;
    };
    const scrolled = () => {
      quietAt = Math.max(quietAt, Date.now() + SCROLL_MS);
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("scroll", scrolled, { capture: true, passive: true });
    const turned = (e: Event) => {
      if (box.current?.contains(e.target as Node)) quietAt = Math.max(quietAt, Date.now() + quietMs);
    };
    window.addEventListener("wheel", turned, { capture: true, passive: true });
    const leave = source.subscribe(changed);
    changed();
    return () => {
      leave();
      clearTimeout(timer);
      clearTimeout(fade);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("wheel", turned, true);
    };
  }, [source, inset, quietMs]);

  useLayoutEffect(() => {
    const was = held.current;
    held.current = undefined;
    if (!was || !box.current) return;
    const rows = rowsIn(box.current);
    const at = rows.findIndex((r) => r.dataset.id === was.id);
    if (at < 0) return;
    for (const r of rows.slice(0, at)) if (r.dataset.fresh === "new") r.dataset.still = "";
    const moved = (rows[at] as HTMLElement).getBoundingClientRect().top - was.top;
    if (moved) paneOf(box.current).scrollTop += moved;
  }, [state.shot]);

  return state;
}
