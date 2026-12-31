import { useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { flushSync } from "react-dom";
import alberoRaw from "../../../assets/albero/albero.js";
import { useMedia } from "./lib/media";
import type { FreshRows } from "./tree-calm";
import { treeRows, type TreeNodeData, type TreeRowData } from "./tree-rows";
import { linesIn, morphInside, moveCard, sameLaid, seatCards, type Kept, type Lines, type Offsets } from "./tree-picture-draw";
import { columnsFor, drawList, gatherLists, linesWithin, listed, type CardRow, type Held, type ListLook } from "./tree-picture-list";
import { branchOf, coveredBy, layPicture, ranksOf, stayingPut, type Box, type Laid, type PictureLayout, type PicturePlan, type Places, type Point } from "./tree-picture-layout";

export type { Knot, PictureLayout, PicturePlan, Places, Planned } from "./tree-picture-layout";

export interface TreePictureHandle {
  show(id: string): void;
  fit(): void;
  bringOut(ids: readonly string[], covered: number): void;
  stand(): PictureStand | undefined;
}

export interface PictureStand {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface PictureDress {
  readonly size: "large" | "middle" | "small";
  readonly width: number;
}

export interface TreePictureProps {
  readonly roots: readonly TreeNodeData[];
  readonly label: string;
  readonly chosen?: string;
  readonly lately?: string;
  readonly fresh?: FreshRows;
  readonly open: (node: TreeNodeData, depth: number) => boolean;
  readonly onToggle: (node: TreeNodeData, open: boolean) => void;
  readonly onChoose: (id: string) => void;
  readonly places?: Places;
  readonly onPlace?: (id: string, x: number, y: number) => void;
  readonly onTidy?: () => void;
  readonly onReturn?: (id: string) => void;
  readonly mayHang?: (id: string, under: string) => boolean;
  readonly onHang?: (id: string, under: string) => void;
  readonly pending?: string;
  readonly layout?: PictureLayout;
  readonly plan?: PicturePlan;
  readonly listsAtLeft?: boolean;
  readonly dress?: (id: string) => PictureDress | undefined;
  readonly start?: PictureStand;
  readonly ref?: Ref<TreePictureHandle>;
}

interface Drawing extends Laid {
  readonly own: Laid;
  readonly inLists: ReadonlyMap<string, Box>;
  readonly segments: readonly [];
  readonly junctions: readonly [];
  readonly edges: readonly [];
}

interface Sheet {
  readonly viewport: HTMLElement;
  readonly controls: readonly HTMLElement[];
  readonly lines: SVGSVGElement;
  el(tag: string, text?: string, cls?: string): HTMLElement;
  svg(tag: string, attrs: Record<string, string | number>): SVGElement;
  place(card: HTMLElement, box: Box): HTMLElement;
  card(spec: object, box: object): HTMLElement;
  graph(): Drawing | null;
  show(graph: object, keep?: string): Point;
  readonly cards: HTMLElement;
  scheduleFit(): void;
  fitAll(): void;
  stand(to: Point & { readonly zoom: number }): void;
  glideTo(id: string, least?: number): void;
  bringIn(box: Omit<Box, "id">): void;
  detach(): void;
}

interface Grab {
  lift(id: string, touch: boolean): boolean;
  move(id: string, dx: number, dy: number): void;
  drop(id: string, dx: number, dy: number): void;
  cancel(id: string): void;
}

interface Lifted {
  readonly id: string;
  readonly branch: ReadonlySet<string>;
  readonly home: string | undefined;
  readonly stay: readonly string[];
  over?: string;
}

interface Flight {
  readonly from: ReadonlyMap<string, Point>;
  readonly fresh: ReadonlySet<string>;
  readonly start: number;
}

const albero = alberoRaw as { mount(doc: Document, options: object): Sheet };

interface Look {
  readonly width: number;
  readonly seat: number;
  readonly indent: number;
  readonly readable: number;
  readonly list: ListLook;
}

const WIDE: Look = { width: 212, seat: 212, indent: 24, readable: 0.8, list: { column: 360, line: 27, most: 4, zoom: 0.8 } };
const NARROW: Look = { width: 256, seat: 256, indent: 18, readable: 0.9, list: { column: 336, line: 42, most: 1, zoom: 0.9 } };
const HOMELY: Look = { width: 236, seat: 236, indent: 20, readable: 1, list: { column: 320, line: 34, most: 4, zoom: 1 } };
const PERSON = 196;
const BROAD = 300;
const BRIEF = 320;
const NEAR = 0.85;
const CLEAR_ENOUGH = 0.7;
const BESIDE = 90;
const AIM_MS = 700;
const EDGE = 16;
const FIRST_KIDS = 3;
const NO_PLACES: Places = {};
const NO_OFFSETS: Offsets = new Map();
const HOME: Point = { x: 0, y: 0 };
const FLIGHT_MS = 200;

interface Seen {
  readonly node: TreeNodeData;
  readonly depth: number;
  readonly parent: string | undefined;
}

function everyNode(roots: readonly TreeNodeData[]): Map<string, Seen> {
  const all = new Map<string, Seen>();
  const walk = (nodes: readonly TreeNodeData[], depth: number, parent: string | undefined) => {
    for (const node of nodes) {
      all.set(node.id, { node, depth, parent });
      if (node.children) walk(node.children, depth + 1, node.id);
    }
  };
  walk(roots, 0, undefined);
  return all;
}

function saidOf({ row, lines }: CardRow, columns: number) {
  const item = row.item;
  const counted = item?.face?.kind === "queue" && item.face.now !== undefined;
  const pressing = (counted ? undefined : item?.tags?.find((t) => t.tone === "bad")?.word) ?? item?.fault;
  return {
    title: item?.title ?? row.label,
    line: item?.face?.open === undefined ? [item?.state.word, item?.who].filter(Boolean).join("  ") : (item.face.counted ?? "open"),
    pressing,
    tone: item?.state.tone ?? "idle",
    color: item?.look?.color,
    foot: row.expandable && item?.face?.kind !== "person" ? (row.open ? "Fold" : "Unfold") : undefined,
    head: row.parent === undefined,
    lines,
    columns,
    ...item?.face,
  };
}

function placesOf(rows: readonly TreeRowData[], places: Places, held: Held | undefined, homely: boolean): Places {
  const all: Record<string, Point> = {};
  for (const { id, item } of rows) {
    const { x, y } = (homely ? undefined : item?.look) ?? {};
    const at = places[id] ?? (x !== undefined && y !== undefined ? { x, y } : undefined);
    if (at) all[id] = at;
  }
  if (held) Object.assign(all, held.stay, { [held.id]: held.at });
  return all;
}

type Said = ReturnType<typeof saidOf>;

function wear(sheet: Sheet, card: HTMLElement, said: Said) {
  const pick = card.querySelector(".ordine-pick");
  if (!pick || !said.kind) return;
  card.dataset.kind = said.kind;
  const add = (words: string, cls: string) => {
    const el = sheet.el("span", words, cls);
    pick.append(el);
    return el;
  };
  if (said.kind === "folder") {
    const steps = said.title.match(/[^/]+\/?/g) ?? [];
    card.querySelector(".ordine-name")?.replaceChildren(...steps.flatMap((step) => [step, sheet.el("wbr")]));
  }
  if (listed(said.kind)) {
    if (said.open !== undefined) add(String(said.open), "zr-tp-count");
    if (said.now) add(said.now + " now", "zr-tp-now");
    if (said.lines.length > 0) card.append(drawList(sheet.el, said.lines, said.columns));
  }
  if (said.kind === "issue" && said.of) {
    const done = said.done ?? 0;
    const line = add(done + " of " + said.of + " done", "zr-tp-done");
    line.style.setProperty("--done", String(Math.min(1, done / said.of)));
  }
}

function seat(kept: Kept, box: Box): void {
  const { card, box: was } = kept;
  kept.box = box;
  if (was?.x !== box.x) card.style.left = box.x + "px";
  if (was?.y !== box.y) card.style.top = box.y + "px";
  if (was?.width !== box.width) card.style.width = box.width + "px";
  if (was?.height !== box.height) card.style.height = box.height + "px";
}

function wearAnew(card: HTMLElement, now: HTMLElement): void {
  for (const key of ["tone", "kind", "size"]) {
    const value = now.dataset[key];
    if (card.dataset[key] === value) continue;
    if (value === undefined) delete card.dataset[key];
    else card.dataset[key] = value;
  }
  const color = now.style.getPropertyValue("--tone");
  if (card.style.getPropertyValue("--tone") !== color) card.style.setProperty("--tone", color);
  for (const cls of ["ordine-lead", "ordine-staff"]) if (card.classList.contains(cls) !== now.classList.contains(cls)) card.classList.toggle(cls);
  morphInside(card, now);
}

function cameraOf(sheet: Sheet): Point & { readonly zoom: number } {
  const [x = 0, y = 0, zoom = 1] = (sheet.viewport.querySelector<HTMLElement>(".ordine-scene")?.style.transform.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
  return { x, y, zoom };
}

function nearestTo(sheet: Sheet, chosen: string | undefined, stays: ReadonlySet<string>): string | undefined {
  const room = sheet.viewport.getBoundingClientRect();
  const x = room.left + room.width / 2;
  const y = room.top + room.height / 2;
  let best: string | undefined;
  let least = Infinity;
  for (const card of sheet.viewport.querySelectorAll<HTMLElement>(".ordine-node")) {
    const id = card.dataset.role as string;
    if (!stays.has(id)) continue;
    const r = card.getBoundingClientRect();
    const seen = r.right > room.left && r.left < room.right && r.bottom > room.top && r.top < room.bottom;
    if (id === chosen && seen) return id;
    const far = Math.hypot((r.left + r.right) / 2 - x, (r.top + r.bottom) / 2 - y);
    if (far < least) [best, least] = [id, far];
  }
  return best;
}

export default function TreePicture(props: TreePictureProps) {
  const { roots, label, chosen, lately, fresh, open, places = NO_PLACES, onTidy, pending, layout = "auto", plan, dress, start, ref } = props;
  const host = useRef<HTMLDivElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const gauge = useRef<HTMLDivElement>(null);
  const [sheet, setSheet] = useState<Sheet>();
  const [turn, setTurn] = useState(0);
  const narrow = useMedia("(max-width: 760px)");
  const homely = dress !== undefined;
  const look = homely ? HOMELY : narrow ? NARROW : WIDE;
  const way = narrow && layout === "auto" ? "down" : layout;
  const nodes = useMemo(() => everyNode(roots), [roots]);
  const rows = treeRows(roots, (id, depth) => open((nodes.get(id) as Seen).node, depth));
  const [held, setHeld] = useState<Held>();
  const out = placesOf(rows, places, held, homely);
  const cardRows = gatherLists(rows, out, held, pending, dress && ((id) => dress(id)?.size === "large"));
  const now = useRef({ props, rows, nodes });
  now.current = { props, rows, nodes };
  const kept = useRef(new Map<string, Kept>());
  const lifted = useRef<Lifted | undefined>(undefined);
  const keep = useRef<string | undefined>(undefined);
  const unfolded = useRef<string | undefined>(undefined);
  const wanted = useRef<string | undefined>(undefined);
  const touched = useRef(false);
  const started = useRef(false);
  const holds = useRef<string | undefined>(undefined);
  const lastChosen = useRef(chosen);
  if (chosen !== undefined) lastChosen.current = chosen;
  const aimed = useRef({ id: "", until: 0 });
  const offsets = useRef<Offsets>(NO_OFFSETS);
  const flight = useRef<Flight | undefined>(undefined);
  const frame = useRef(0);
  const lines = useRef<Lines | undefined>(undefined);
  const cover = useRef(0);
  const home = useRef<string | undefined>(undefined);
  const again = () => setTurn((n) => n + 1);
  const aimAgain = (on: Sheet) => {
    const { id, until } = aimed.current;
    if (now.current.props.listsAtLeft && performance.now() < until && on.graph()?.inLists.has(id)) aim(on, id);
  };
  const elementOf = (id: string): HTMLElement | undefined => {
    const card = kept.current.get(id)?.card;
    if (card) return card;
    for (const one of kept.current.values()) {
      if (one.lines.some((l) => l.id === id)) return [...one.card.querySelectorAll<HTMLElement>(".zr-tp-line")].find((li) => li.dataset.role === id);
    }
    return undefined;
  };
  const fold = (id: string, card: string) => {
    const at = now.current.rows.find((r) => r.id === id);
    const node = now.current.nodes.get(id)?.node;
    if (!at || !node) return;
    touched.current = true;
    keep.current = card;
    unfolded.current = at.open || id !== card ? undefined : id;
    now.current.props.onToggle(node, !at.open);
  };
  const measureAnew = () => {
    for (const one of kept.current.values()) one.face = "";
    again();
  };

  const paint = (on: Sheet, to: Offsets, fresh?: ReadonlySet<string>, fade = 1) => {
    const laid = on.graph()?.own;
    if (!laid) return;
    offsets.current = to;
    if (homely) on.lines.style.opacity = to.size > 0 ? "0" : "";
    for (const [id, one] of kept.current) moveCard(one, to.get(id) ?? HOME, fresh?.has(id) ? fade : 1);
    lines.current?.draw(laid, to, lifted.current?.id ?? now.current.props.chosen, now.current.props.pending);
  };
  const land = (on: Sheet) => {
    cancelAnimationFrame(frame.current);
    flight.current = undefined;
    paint(on, NO_OFFSETS);
  };
  const fly = (on: Sheet, time: number) => {
    const at = flight.current;
    if (!at) return;
    const t = Math.min(1, Math.max(0, (time - at.start) / FLIGHT_MS));
    if (t === 1) return land(on);
    const left = (1 - t) ** 3;
    paint(on, new Map([...at.from].map(([id, p]) => [id, { x: p.x * left, y: p.y * left }])), at.fresh, 1 - left);
    frame.current = requestAnimationFrame((next) => fly(on, next));
  };

  useLayoutEffect(() => {
    const hover = (at: Lifted, over: string | undefined) => {
      if (at.over === over) return;
      if (at.over !== undefined) elementOf(at.over)?.classList.remove("zr-tp-over", "zr-tp-home");
      if (over !== undefined) elementOf(over)?.classList.add(over === at.home ? "zr-tp-home" : "zr-tp-over");
      kept.current.get(at.id)?.card.classList.toggle("zr-tp-hangs", over !== undefined);
      at.over = over;
    };
    const settle = () => {
      const was = lifted.current;
      if (!was) return;
      hover(was, undefined);
      for (const id of was.branch) kept.current.get(id)?.card.classList.remove("zr-tp-lifted");
      lifted.current = undefined;
      setHeld(undefined);
      again();
    };
    const pointer = { x: 0, y: 0 };
    const follow = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    };
    const under = (at: Lifted): string | undefined => {
      const { mayHang } = now.current.props;
      const lines = document.elementsFromPoint?.(pointer.x, pointer.y) ?? [];
      const list = lines.map((e) => e.closest<HTMLElement>("article")).find((e) => e && !at.branch.has(e.dataset.role as string));
      const line = lines.map((e) => e.closest<HTMLElement>(".zr-tp-line")).find((e) => e && list?.contains(e));
      if (line?.dataset.role !== undefined && line.dataset.role !== at.id && mayHang?.(at.id, line.dataset.role)) return line.dataset.role;
      if (list && at.home !== undefined && list.dataset.role === at.home) return at.home;
      return undefined;
    };
    const grab: Grab = {
      lift(id, touch) {
        let stays: readonly string[] = [];
        const line = mounted.graph()?.inLists.get(id);
        if (line && now.current.props.onPlace) {
          const drawn = mounted.graph() as Drawing;
          const list = [...kept.current].find(([, one]) => one.lines.some((l) => l.id === id))?.[0] as string;
          const from = drawn.own.byId.get(list) as Box;
          land(mounted);
          keep.current = list;
          const at = { x: line.x - from.x, y: line.y - from.y };
          flushSync(() => setHeld({ id, at }));
          const stay = stayingPut(drawn.own, (mounted.graph() as Drawing).own, list, Object.keys(now.current.props.places ?? NO_PLACES));
          stays = Object.keys(stay);
          if (stays.length > 0) {
            keep.current = list;
            flushSync(() => setHeld({ id, at, stay }));
          }
          land(mounted);
        }
        const laid = mounted.graph()?.own;
        const up = laid?.parent.get(id);
        if (!laid || !now.current.props.onPlace || (up === undefined && laid.parent.size === laid.nodes.length - 1)) return false;
        const left = new Set(stays.flatMap((one) => [...branchOf(laid, one)]));
        const branch = new Set([...branchOf(laid, id)].filter((one) => !left.has(one)));
        land(mounted);
        for (const one of branch) kept.current.get(one)?.card.classList.add("zr-tp-lifted");
        const home = up !== undefined && now.current.nodes.get(id)?.node.item?.face && listed(now.current.nodes.get(up)?.node.item?.face?.kind) ? up : undefined;
        lifted.current = { id, branch, home, stay: stays };
        touched.current = true;
        if (touch && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(10);
        return true;
      },
      move(id, dx, dy) {
        const at = lifted.current;
        if (!at) return;
        const { mayHang } = now.current.props;
        const line = under(at);
        const over = line ?? (mayHang && coveredBy((mounted.graph() as Drawing).own, id, { x: dx, y: dy }, at.branch));
        hover(at, over !== undefined && (line !== undefined || mayHang?.(id, over)) ? over : undefined);
        paint(mounted, new Map([...at.branch].map((one) => [one, { x: dx, y: dy }])));
      },
      drop(id, dx, dy) {
        const laid = (mounted.graph() as Drawing).own;
        const up = laid.parent.get(id);
        const at = laid.at.get(id) as Point;
        const from = up === undefined ? { x: 0, y: 0 } : (laid.at.get(up) as Point);
        const { over, home, stay = [] } = lifted.current ?? {};
        const { onPlace, onReturn, places: placed } = now.current.props;
        const settleAt = (one: string, base: Point) => {
          const own = laid.at.get(one) as Point;
          onPlace?.(one, Math.round(own.x - base.x), Math.round(own.y - base.y));
        };
        keep.current = up;
        settle();
        if (over !== undefined && over === home) {
          if (!placed?.[id]) return;
          for (const one of branchOf(laid, id)) {
            let above = laid.parent.get(one);
            while (above !== id && above !== undefined && !placed[above]) above = laid.parent.get(above);
            if (one !== id && above === id && placed[one]) settleAt(one, from);
          }
          return onReturn?.(id);
        }
        if (over !== undefined) return now.current.props.onHang?.(id, over);
        for (const one of stay) {
          const base = laid.at.get(laid.parent.get(one) as string) as Point;
          settleAt(one, { x: base.x + dx, y: base.y + dy });
        }
        onPlace?.(id, Math.round(at.x + dx - from.x), Math.round(at.y + dy - from.y));
      },
      cancel: settle,
    };
    const mounted = albero.mount(document, {
      label,
      fill: true,
      steady: true,
      readable: look.readable,
      wholeFit: homely ? 1 : 0.25,
      inset: () => {
        if (homely && cover.current === 0) return {};
        if (cover.current > 0) return { top: cover.current };
        const own = tools.current?.parentElement;
        const laid = mounted.graph()?.own;
        if (!own || !laid || own.offsetWidth >= mounted.viewport.clientWidth) return {};
        const foot = own.offsetHeight + 24;
        const tall = laid.height * look.readable > mounted.viewport.clientHeight - foot;
        return tall ? { left: own.offsetWidth + 24 } : { bottom: foot };
      },
      frame: () => {
        const laid = mounted.graph();
        const head = now.current.props.chosen ?? now.current.rows[0]?.id;
        const couple = [...(laid?.knots?.values() ?? [])].find((k) => k.ups.length > 1 && k.ups.includes(head as string));
        const boxes = couple?.ups.map((id) => laid?.byId.get(id) as Box);
        if (!boxes) return undefined;
        const x = Math.min(...boxes.map((b) => b.x));
        return { x, width: Math.max(...boxes.map((b) => b.x + b.width)) - x };
      },
      anchor: () => {
        const last = lastChosen.current;
        const stands = last !== undefined && mounted.graph()?.nodes.some((n) => n.id === last);
        return now.current.props.chosen ?? (stands ? last : now.current.rows[0]?.id);
      },
      grab,
      onCamera: ({ held }: { held: boolean }) => {
        touched.current ||= held;
      },
    });
    kept.current = new Map();
    offsets.current = NO_OFFSETS;
    lines.current = linesIn(mounted.lines, (tag, attrs) => mounted.svg(tag, attrs));
    touched.current = false;
    mounted.viewport.addEventListener("pointerdown", follow, true);
    const letGo = () => (holds.current = undefined);
    for (const by of ["pointerdown", "wheel", "keydown"]) mounted.viewport.addEventListener(by, letGo, { capture: true, passive: true });
    mounted.viewport.addEventListener("pointermove", follow, true);
    host.current?.append(mounted.viewport);
    tools.current?.replaceChildren(...mounted.controls);
    setSheet(mounted);
    const sized = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => aimAgain(mounted));
    sized?.observe(mounted.viewport);
    document.fonts?.addEventListener("loadingdone", measureAnew);
    return () => {
      document.fonts?.removeEventListener("loadingdone", measureAnew);
      cancelAnimationFrame(frame.current);
      flight.current = undefined;
      sized?.disconnect();
      mounted.detach();
      mounted.viewport.remove();
    };
  }, [label, look]);

  type Dressed = Said & { readonly dress: PictureDress | undefined };
  const faces = cardRows.map((c): Dressed => {
    const worn = dress?.(c.id);
    const wanted = columnsFor(c.lines.length, look.list, window.innerHeight);
    const said = saidOf(c, worn ? Math.min(wanted, Math.max(1, Math.floor(worn.width / look.list.column))) : wanted);
    const brief = worn?.size === "small" && worn.width < BRIEF && !listed(said.kind);
    return { ...said, ...(homely && { head: false }), ...(brief && { line: c.row.item?.state.word ?? "" }), dress: worn };
  });
  const shape = JSON.stringify([way, held, cardRows.map((c, i) => [c.id, c.parent, faces[i], c.row.item?.look])]);

  useLayoutEffect(() => {
    if (!sheet || lifted.current) return;
    const cards = new Map<string, Kept>();
    const measure: { readonly kept: Kept; readonly card: HTMLElement }[] = [];
    const plain = (kind: string | undefined) => (kind === "seat" ? look.seat : kind === "person" ? PERSON : look.width);
    const widths = new Map(cardRows.map((c, i) => [c.id, dress?.(c.id)?.width ?? (c.lines.length > 0 ? (faces[i] as Said).columns * look.list.column : c.row.item?.face?.wide ? BROAD : plain(c.row.item?.face?.kind))]));
    const widthOf = (id: string) => widths.get(id) ?? look.width;
    cardRows.forEach(({ row }, i) => {
      const said = faces[i] as Dressed;
      const face = JSON.stringify(said);
      const was = kept.current.get(row.id);
      if (was?.face === face) {
        cards.set(row.id, was);
        return;
      }
      const toggle = () => fold(row.id, row.id);
      const card = sheet.card(
        {
          id: row.id,
          title: said.title,
          mark: "tone",
          line: said.line,
          flag: said.pressing ? { text: said.pressing, tone: "bad" } : null,
          onPick: () => now.current.props.onChoose(row.id),
          footer: said.foot && !said.dress ? { text: said.foot, label: said.foot + " " + said.title, expanded: row.open, onToggle: toggle } : null,
        },
        { x: 0, y: 0, width: widthOf(row.id), height: 0, kind: said.head ? "lead" : "staff" },
      );
      card.style.height = "auto";
      card.dataset.tone = said.tone;
      if (said.color) card.style.setProperty("--tone", said.color);
      if (said.dress) card.dataset.size = said.dress.size;
      wear(sheet, card, said);
      card.querySelector(".zr-tp-list")?.addEventListener("click", (e) => {
        const on = e.target as Element;
        const id = on.closest<HTMLElement>(".zr-tp-line")?.dataset.role;
        if (id === undefined) return;
        if (on.closest(".ordine-fold")) fold(id, row.id);
        else now.current.props.onChoose(id);
      });
      const made: Kept = was ?? { card, face, height: 0, box: undefined, move: "", fade: "", picked: false, news: undefined, lines: [], rank: 0 };
      made.face = face;
      cards.set(row.id, made);
      measure.push({ kept: made, card });
    });
    if (measure.length > 0) {
      gauge.current?.append(...measure.map((m) => m.card));
      for (const m of measure) {
        m.kept.height = Math.ceil(m.card.offsetHeight);
        m.kept.lines = linesWithin(m.card);
      }
      for (const { kept: one, card } of measure) {
        if (one.card !== card) wearAnew(one.card, card);
        card.remove();
      }
      if (document.fonts?.status === "loading") void document.fonts.ready.then(measureAnew);
    }
    kept.current = cards;

    const ways = new Map(rows.map((r) => [r.id, narrow ? undefined : r.item?.look?.layout]));
    const laid = layPicture(cardRows, { widthOf, layout: way, indent: look.indent, heightOf: (id) => cards.get(id)?.height ?? 0, layoutOf: (id) => ways.get(id), isList: (id) => (cards.get(id)?.lines.length ?? 0) > 0 }, out, plan);
    const byHand = Object.keys(places);
    const ranks = ranksOf(laid, [...Object.keys(out).filter((id) => !places[id]), ...byHand]);
    for (const [id, one] of cards) {
      const rank = ranks.get(id) ?? 0;
      if (one.rank === rank) continue;
      one.rank = rank;
      if (rank > 0) one.card.style.setProperty("--rank", String(rank));
      else one.card.style.removeProperty("--rank");
    }
    const before = sheet.graph()?.own ?? null;
    const inLists = new Map<string, Box>();
    for (const [id, one] of cards) {
      const box = laid.byId.get(id) as Box;
      for (const line of one.lines) if (line.id !== held?.id) inLists.set(line.id, { ...line, x: box.x + line.x, y: box.y + line.y });
    }
    const rest = before !== null && sameLaid(before, laid);
    if (!rest) {
      const back = holds.current !== undefined && laid.byId.has(holds.current) ? holds.current : undefined;
      const still = keep.current ?? back ?? (before ? nearestTo(sheet, chosen, new Set(laid.byId.keys())) : undefined);
      const place = chosen + " " + sheet.viewport.clientWidth;
      const goes = homely && home.current !== place;
      home.current = place;
      const was = cameraOf(sheet);
      const tall = homely ? Math.max(laid.height, sheet.viewport.clientHeight - 24) : laid.height;
      const slid = sheet.show({ ...laid, height: tall, nodes: [...laid.nodes, ...inLists.values()], own: laid, inLists, segments: [], junctions: [], edges: [] }, goes ? undefined : still);
      const first = started.current || touched.current || !start ? undefined : laid.byId.get(start.id);
      if (first && start) {
        started.current = true;
        holds.current = start.id;
        touched.current = true;
        sheet.stand({ zoom: start.zoom, x: start.x - first.x * start.zoom, y: start.y - first.y * start.zoom });
      } else if (goes) sheet.fitAll();
      const is = cameraOf(sheet);
      const shift = goes ? HOME : slid;
      seatCards(sheet.cards, laid.nodes.map((n) => (cards.get(n.id) as Kept).card));
      for (const box of laid.nodes) seat(cards.get(box.id) as Kept, box);
      const from = new Map<string, Point>();
      const arrived = new Set<string>();
      if (before) for (const { id, x, y } of laid.nodes) {
        const old = before.byId.get(id);
        if (!old) {
          arrived.add(id);
          continue;
        }
        const by = offsets.current.get(id) ?? HOME;
        const off = goes ? { x: ((old.x + by.x) * was.zoom + was.x - is.x) / is.zoom - x, y: ((old.y + by.y) * was.zoom + was.y - is.y) / is.zoom - y } : { x: old.x + by.x - shift.x - x, y: old.y + by.y - shift.y - y };
        if (Math.abs(off.x) >= 1 || Math.abs(off.y) >= 1) from.set(id, off);
      }
      cancelAnimationFrame(frame.current);
      if ((touched.current || (homely && before)) && !matchMedia("(prefers-reduced-motion: reduce)").matches && (from.size > 0 || arrived.size > 0)) {
        flight.current = { from, fresh: arrived, start: performance.now() };
        fly(sheet, flight.current.start);
      } else land(sheet);
      if (!touched.current && !homely) sheet.scheduleFit();
    } else if (offsets.current.size > 0 && !flight.current) {
      flight.current = { from: offsets.current, fresh: new Set(), start: performance.now() };
      fly(sheet, flight.current.start);
    }
    const opened = unfolded.current;
    if (opened !== undefined && (laid.under.has(opened) || (cards.get(opened)?.lines.length ?? 0) > 0)) {
      unfolded.current = undefined;
      const room = (span: number) => span / Number(sheet.viewport.querySelector<HTMLElement>(".ordine-scene")?.style.getPropertyValue("--ordine-zoom") || 1) - 34;
      const own = laid.byId.get(opened) as Box;
      const all = [own, ...(laid.under.get(opened) ?? []).map((id) => laid.byId.get(id) as Box)];
      const left = Math.min(...all.map((b) => b.x));
      const width = Math.max(...all.map((b) => b.x + b.width)) - left;
      const height = Math.max(...all.slice(0, FIRST_KIDS + 1).map((b) => b.y + b.height)) - own.y;
      const fits = width <= room(sheet.viewport.clientWidth);
      sheet.bringIn({ x: fits ? left : own.x, width: fits ? width : own.width, y: own.y, height: Math.min(height, room(sheet.viewport.clientHeight)) });
    }
    keep.current = undefined;
    if (wanted.current !== undefined && (laid.byId.has(wanted.current) || inLists.has(wanted.current))) light(sheet, wanted.current);
    else if (!rest) aimAgain(sheet);
  }, [sheet, shape, places, plan, held, look, turn]);

  useLayoutEffect(() => {
    if (!sheet || lifted.current) return;
    for (const [id, one] of kept.current) {
      const picked = id === chosen;
      if (one.picked !== picked) {
        one.picked = picked;
        one.card.classList.toggle("ordine-picked", picked);
        one.card.querySelector(".ordine-pick")?.setAttribute("aria-pressed", String(picked));
      }
      for (const li of one.card.querySelectorAll<HTMLElement>(".zr-tp-line")) {
        const own = li.dataset.role as string;
        li.classList.toggle("ordine-picked", own === chosen);
        li.classList.toggle("zr-tp-lately", own === lately && own !== chosen);
        li.querySelector(".ordine-pick")?.setAttribute("aria-pressed", String(own === chosen));
        const line = fresh?.get(own)?.kind;
        if (line) li.dataset.fresh = line;
        else delete li.dataset.fresh;
      }
      const news = fresh?.get(id)?.kind;
      if (one.news === news) continue;
      one.news = news;
      if (news) one.card.dataset.fresh = news;
      else delete one.card.dataset.fresh;
    }
  }, [sheet, shape, turn, chosen, lately, fresh]);

  useLayoutEffect(() => {
    const laid = sheet?.graph()?.own;
    if (laid && !lifted.current) lines.current?.draw(laid, offsets.current, chosen, pending);
  }, [sheet, chosen, turn, pending]);

  const aim = (on: Sheet, id: string) => {
    const list = now.current.props.listsAtLeft && on.graph()?.inLists.get(id);
    const own = list && [...kept.current.values()].find((one) => one.lines.some((l) => l.id === id))?.box;
    const { zoom } = cameraOf(on);
    const seenWhole = list && own && (list.x + list.width - own.x) * zoom <= on.viewport.clientWidth - 2 * EDGE;
    if (list && own && zoom >= CLEAR_ENOUGH) on.bringIn({ x: seenWhole ? own.x : list.x, width: seenWhole ? Infinity : list.width, y: list.y - BESIDE, height: list.height + 2 * BESIDE });
    else on.glideTo(id, NEAR);
  };
  const light = (on: Sheet, id: string) => {
    holds.current = undefined;
    wanted.current = undefined;
    touched.current = true;
    aimed.current = { id, until: performance.now() + AIM_MS };
    aim(on, id);
    const card = elementOf(id);
    if (!card) return;
    card.classList.remove("zr-tp-lit");
    void card.offsetWidth;
    card.classList.add("zr-tp-lit");
    card.addEventListener("animationend", () => card.classList.remove("zr-tp-lit"), { once: true });
  };

  useImperativeHandle(ref, () => ({
    show(id) {
      wanted.current = id;
      if (sheet?.graph()?.nodes.some((n) => n.id === id)) return light(sheet, id);
      const { nodes: all, props: at } = now.current;
      const trail: Seen[] = [];
      for (let up = all.get(id)?.parent; up !== undefined; up = all.get(up)?.parent) trail.unshift(all.get(up) as Seen);
      for (const { node, depth } of trail) if (!at.open(node, depth)) at.onToggle(node, true);
    },
    fit: () => sheet?.fitAll(),
    stand() {
      const laid = sheet?.graph()?.own;
      const id = laid && nearestTo(sheet as Sheet, now.current.props.chosen, new Set(laid.byId.keys()));
      const box = id === undefined ? undefined : laid?.byId.get(id);
      if (!sheet || !box) return undefined;
      const { x, y, zoom } = cameraOf(sheet);
      return { id: box.id, x: x + box.x * zoom, y: y + box.y * zoom, zoom };
    },
    bringOut(ids, covered) {
      const boxes = ids.flatMap((id) => sheet?.graph()?.nodes.find((n) => n.id === id) ?? []);
      if (!sheet || boxes.length === 0) return;
      const x = Math.min(...boxes.map((b) => b.x));
      const y = Math.min(...boxes.map((b) => b.y));
      const width = Math.max(...boxes.map((b) => b.x + b.width)) - x;
      const height = Math.max(...boxes.map((b) => b.y + b.height)) - y;
      cover.current = covered;
      sheet.bringIn({ x, y, width, height });
      cover.current = 0;
    },
  }), [sheet]);

  const moved = onTidy !== undefined && Object.keys(places).length > 0;
  return (
    <div className="ordine zr-tp">
      <div className="zr-tp-sheet" ref={host} />
      <div className="zr-tp-tools">
        <div className="zr-tp-zoom" ref={tools} />
        {moved && (
          <button type="button" className="z2-btn" onClick={onTidy}>
            Tidy
          </button>
        )}
      </div>
      <div className="zr-tp-gauge" ref={gauge} aria-hidden="true" />
    </div>
  );
}
