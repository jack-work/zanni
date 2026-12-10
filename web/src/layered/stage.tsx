import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMedia } from "../../../packages/react/src/lib/media";
import type { Fitted, LayeredEdge, LayeredNode, Layout } from "./layout";
import type { Box } from "./route";

export type Dir = "both" | "out" | "in";

export interface EdgeStyle {
  readonly dash?: boolean;
  readonly arrow?: boolean;
}

export interface StageGraph<N extends LayeredNode> {
  readonly nodes: readonly N[];
  readonly edges: readonly LayeredEdge[];
}

const MARGIN = 24;

export function touches(e: { a: string; b: string }, sel: string | undefined, dir: Dir): boolean {
  if (!sel) return true;
  if (dir === "out") return e.a === sel;
  if (dir === "in") return e.b === sel;
  return e.a === sel || e.b === sel;
}

const shortfall = (from: number, to: number, low: number, high: number): number => {
  const gap = from < low ? from - low : to > high ? Math.min(to - high, from - low) : 0;
  return gap < 0 ? Math.floor(gap) : Math.ceil(gap);
};

const STAGE_SCROLL_KEYS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End", " "];

export type KeyOrigin = "stage" | "node" | "other";

export const readerKey = (key: string, origin: KeyOrigin): boolean => STAGE_SCROLL_KEYS.includes(key) && (origin === "stage" || (origin === "node" && key !== " "));

const originOf = (ev: React.KeyboardEvent<HTMLElement>): KeyOrigin => (ev.target === ev.currentTarget ? "stage" : (ev.target as Element).closest?.("[data-node]") ? "node" : "other");

export function revealNode(box: HTMLElement, node: Element, scrollPage: boolean): void {
  const at = node.getBoundingClientRect();
  const view = box.getBoundingClientRect();
  const left = view.left + box.clientLeft;
  const top = view.top + box.clientTop;
  box.scrollLeft += shortfall(at.left, at.right, left, left + box.clientWidth);
  box.scrollTop += shortfall(at.top, at.bottom, top, top + box.clientHeight);
  if (!scrollPage) return;
  const now = node.getBoundingClientRect();
  window.scrollBy(0, shortfall(now.top, now.bottom, 0, window.innerHeight));
}

const shown = (on: Readonly<Record<string, boolean>> | undefined, kind: string): boolean => on?.[kind] !== false;

export function litNodes(graph: StageGraph<LayeredNode>, on: Readonly<Record<string, boolean>> | undefined, sel: string | undefined, dir: Dir): Set<string> {
  const lit = new Set<string>(sel ? [sel] : graph.nodes.map((n) => n.id));
  if (sel) for (const e of graph.edges) if (shown(on, e.kind) && touches(e, sel, dir)) lit.add(e.a).add(e.b);
  return lit;
}

export interface NodeParts {
  readonly label: string;
  readonly sub: string;
}

export type NodeRenderer<N extends LayeredNode> = (node: N, box: Box, text: Fitted, ids: NodeParts) => ReactNode;

export interface StageProps<N extends LayeredNode> {
  readonly graph: StageGraph<N>;
  readonly layout: Layout;
  readonly kinds: Readonly<Record<string, EdgeStyle>>;
  readonly label: string;
  readonly centre?: string;
  readonly phoneFloor?: number;
  readonly selected: string | undefined;
  readonly on?: Readonly<Record<string, boolean>>;
  readonly dir: Dir;
  readonly anim: boolean;
  readonly hits?: readonly string[];
  readonly onSelect: (id: string | undefined) => void;
  readonly node?: NodeRenderer<N>;
}

export function plainNode<N extends LayeredNode>(n: N, box: Box, text: Fitted, ids: NodeParts): ReactNode {
  return (
    <>
      <title>{n.label + ", " + n.sub}</title>
      <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={9} />
      <text id={ids.label} className="og-label" x={box.x + box.w / 2} y={box.y + box.h / 2 - 2} textAnchor="middle">
        {text.label}
      </text>
      <text id={ids.sub} className="og-sub" x={box.x + box.w / 2} y={box.y + box.h / 2 + 14} textAnchor="middle">
        {text.sub}
      </text>
    </>
  );
}

function readingOrder(graph: StageGraph<LayeredNode>, layout: Layout): string[] {
  const placed = graph.nodes.flatMap((n) => {
    const box = layout.boxes.get(n.id);
    return box && layout.text.get(n.id) ? [{ id: n.id, x: box.x, y: box.y }] : [];
  });
  return placed.sort((a, b) => a.y - b.y || a.x - b.x).map((p) => p.id);
}

const STEP: Record<string, (at: number, n: number) => number> = {
  ArrowDown: (at, n) => Math.min(n - 1, at + 1),
  ArrowRight: (at, n) => Math.min(n - 1, at + 1),
  ArrowUp: (at) => Math.max(0, at - 1),
  ArrowLeft: (at) => Math.max(0, at - 1),
  Home: () => 0,
  End: (_, n) => n - 1,
};

const ZOOM_MIN = 0.05;
const ZOOM_MAX = 2;
const ZOOM_STEP = 1.5;
const NARROW = "(max-width: 900px)";
const PHONE_FLOOR = 0.5;

function fitScale(canvas: number, room: number): number {
  if (canvas <= 0 || room <= 0) return 1;
  return Math.max(ZOOM_MIN, Math.min(1, room / canvas));
}

function useRoom(el: React.RefObject<HTMLDivElement | null>): number {
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const box = el.current;
    if (!box) return;
    setRoom(box.clientWidth);
    if (typeof ResizeObserver !== "function") return;
    const watch = new ResizeObserver(() => setRoom(box.clientWidth));
    watch.observe(box);
    return () => watch.disconnect();
  }, [el]);
  return room;
}

export function Stage<N extends LayeredNode>({ graph, layout, kinds, label, centre, phoneFloor = PHONE_FLOOR, selected, on, dir, anim, hits, onSelect, node = plainNode }: StageProps<N>) {
  const stage = useRef<HTMLDivElement>(null);
  const room = useRoom(stage);
  const narrow = useMedia(NARROW);
  const [zoom, setZoom] = useState<number | "fit" | undefined>(undefined);
  const uid = useId();
  const [focus, setFocus] = useState<string>();
  const order = useMemo(() => readingOrder(graph, layout), [graph, layout]);
  const at = useMemo(() => new Map(order.map((id, i) => [id, i] as const)), [order]);
  const stop = focus !== undefined && at.has(focus) ? focus : selected !== undefined && at.has(selected) ? selected : order[0];
  const svg = useRef<SVGSVGElement>(null);
  const move = (from: string, key: string): boolean => {
    const step = STEP[key];
    const i = at.get(from);
    if (!step || i === undefined || order.length === 0) return false;
    const to = order[step(i, order.length)]!;
    setFocus(to);
    for (const el of svg.current?.querySelectorAll<SVGGElement>("[data-node]") ?? []) if (el.getAttribute("data-node") === to) el.focus();
    return true;
  };
  const b = layout.bounds;
  const lit = litNodes(graph, on, selected, dir);
  const found = useMemo(() => (hits ? new Set(hits) : undefined), [hits]);
  const width = b.w + MARGIN * 2;
  const height = b.h + MARGIN * 2;
  const fit = fitScale(width, room);
  const mode = zoom ?? (narrow ? (fit >= phoneFloor ? "fit" : phoneFloor) : 1);
  const scale = mode === "fit" ? fit : mode;
  const kept = useRef<{ x: number; y: number } | undefined>(undefined);
  const rescale = (next: number | "fit"): void => {
    reader.current = true;
    const box = stage.current;
    if (box) kept.current = { x: (box.scrollLeft + box.clientWidth / 2) / scale, y: (box.scrollTop + box.clientHeight / 2) / scale };
    setZoom(next === "fit" ? "fit" : Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, next)));
  };
  useEffect(() => {
    const box = stage.current;
    const c = kept.current;
    kept.current = undefined;
    if (!box || !c) return;
    box.scrollLeft = c.x * scale - box.clientWidth / 2;
    box.scrollTop = c.y * scale - box.clientHeight / 2;
  }, [scale]);
  const centred = useRef(false);
  useEffect(() => {
    const box = stage.current;
    if (centred.current || !box || zoom !== undefined || room === 0) return;
    centred.current = true;
    const at = centre !== undefined ? layout.boxes.get(centre) : undefined;
    if (!at) return;
    box.scrollLeft = (at.x + at.w / 2 - (b.x - MARGIN)) * scale - box.clientWidth / 2;
    box.scrollTop = (at.y + at.h / 2 - (b.y - MARGIN)) * scale - box.clientHeight / 2;
  }, [room, scale]);
  const placed = selected !== undefined && layout.boxes.has(selected);
  const sized = room > 0;
  const revealed = useRef<string | undefined>(undefined);
  const reader = useRef(false);
  useEffect(() => {
    const box = stage.current;
    if (!placed) {
      revealed.current = undefined;
      return;
    }
    if (!box || !sized) return;
    const first = revealed.current !== selected;
    if (!first && reader.current) return;
    revealed.current = selected;
    reader.current = false;
    for (const el of box.querySelectorAll<SVGGElement>("[data-node]")) if (el.getAttribute("data-node") === selected) revealNode(box, el, first);
  }, [selected, placed, sized, scale, b.x, b.y, b.w, b.h]);
  const pct = Math.round(scale * 100);
  return (
    <div className="og-stage-wrap">
    <div className="og-zoom" role="group" aria-label="Zoom">
      <button type="button" className="og-chip og-plain" aria-label="Zoom out" disabled={scale <= ZOOM_MIN} onClick={() => rescale(scale / ZOOM_STEP)}>
        −
      </button>
      <button type="button" className="og-chip og-plain" aria-pressed={mode === "fit"} onClick={() => rescale("fit")}>
        fit
      </button>
      <button type="button" className="og-chip og-plain" aria-label="Zoom in" disabled={scale >= ZOOM_MAX} onClick={() => rescale(scale * ZOOM_STEP)}>
        +
      </button>
      <span className="og-zoom-pct" data-field="zoom" aria-live="polite">
        {pct + "%"}
      </span>
    </div>
    <div ref={stage} className="og-stage" data-field="stage" data-scale={scale} tabIndex={-1} onWheel={() => (reader.current = true)} onPointerDown={() => (reader.current = true)} onTouchStart={() => (reader.current = true)} onKeyDown={(ev) => { if (readerKey(ev.key, originOf(ev))) reader.current = true; }}>
      <svg ref={svg} className={"og-svg" + (anim ? " og-anim" : "")} viewBox={`${b.x - MARGIN} ${b.y - MARGIN} ${width} ${height}`} width={Math.round(width * scale)} height={Math.round(height * scale)} role="group" aria-label={label} onClick={() => onSelect(undefined)}>
        <defs>
          {Object.keys(kinds).filter((k) => kinds[k]!.arrow !== false).map((k) => (
            <marker key={k} id={"og-m-" + k} className={"og-mk og-mk-" + k} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0,0 L10,5 L0,10 z" />
            </marker>
          ))}
        </defs>
        <g>
          {layout.edges.map((e, i) => {
            const show = shown(on, e.kind);
            const hit = show && touches(e, selected, dir);
            const style = kinds[e.kind] ?? {};
            return (
              <path key={i} className={"og-edge og-e-" + e.kind + (style.dash ? " og-dashed" : "") + (!show ? " og-hide" : show && !hit ? " og-dim" : "")} d={e.d} markerEnd={style.arrow === false ? undefined : `url(#og-m-${e.kind})`} data-edge={e.kind} data-from={e.a} data-to={e.b} />
            );
          })}
        </g>
        <g>
          {graph.nodes.map((n, i) => {
            const box = layout.boxes.get(n.id);
            const text = layout.text.get(n.id);
            if (!box || !text) return null;
            const cls = ["og-node", "og-" + n.kind, n.tone ? "og-tone-" + n.tone : "", selected === n.id ? "og-sel" : "", (selected && !lit.has(n.id)) || (found && !found.has(n.id) && n.id !== selected) ? "og-dim" : "", found?.has(n.id) ? "og-hit" : ""].filter(Boolean).join(" ");
            const pick = (): void => onSelect(selected === n.id ? undefined : n.id);
            return (
              <g
                key={n.id}
                className={cls}
                data-node={n.id}
                data-kind={n.kind}
                role="button"
                tabIndex={stop === n.id ? 0 : -1}
                aria-pressed={selected === n.id}
                aria-labelledby={`${uid}n${i}l ${uid}n${i}s`}
                onClick={(ev) => {
                  ev.stopPropagation();
                  pick();
                }}
                onFocus={() => setFocus(n.id)}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    pick();
                  } else if (move(n.id, ev.key)) ev.preventDefault();
                }}
              >
                {node(n, box, text, { label: `${uid}n${i}l`, sub: `${uid}n${i}s` })}
              </g>
            );
          })}
        </g>
        <g>
          {layout.edges.map((e, i) => {
            if (!e.label || !e.lp) return null;
            const show = shown(on, e.kind);
            const hit = show && touches(e, selected, dir);
            return (
              <text key={i} className={"og-elabel og-l-" + e.kind + (!show ? " og-hide" : show && !hit ? " og-dim" : "")} x={e.lp.x} y={e.lp.y + 4} textAnchor="middle">
                {e.label}
              </text>
            );
          })}
        </g>
      </svg>
    </div>
    </div>
  );
}
