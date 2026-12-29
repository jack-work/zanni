import type { Knot, PictureDress, PicturePlan, TreeNodeData } from "zanni-react";

const EDGE = 24;
const SPARE = 25;
const SMALL = 212;
const SMALL_MOST = 316;
const SMALL_PART = 0.27;
const CAPTION = 22;
const CAPTION_LETTERS = 26;
const CHILD = 236;
const LARGE_MOST = 560;
const NARROW = 760;
const GAP = 12;
const DROP = 30;
const RAIL = 18;
const ASIDE = 44;
const LANE = 7;
const GROUP = 26;

interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Hung {
  readonly id: string;
  readonly under: string;
}

export interface Focus {
  readonly node: string;
  readonly spine: readonly string[];
  readonly captions: ReadonlyMap<string, string>;
  readonly beside: readonly {
    readonly under: string | undefined;
    readonly ids: readonly string[];
  }[];
  readonly children: readonly string[];
  readonly lines: readonly string[];
  readonly list: boolean;
  readonly hung: Hung | undefined;
  readonly roots: readonly TreeNodeData[];
}

function trail(nodes: readonly TreeNodeData[], id: string): readonly TreeNodeData[] | undefined {
  for (const n of nodes) {
    if (n.id === id) return [n];
    const below = trail(n.children ?? [], id);
    if (below) return [n, ...below];
  }
  return undefined;
}

const shortened = (name: string): string =>
  name.length > CAPTION_LETTERS ? name.slice(0, CAPTION_LETTERS - 1).trimEnd() + "…" : name;

const nameOf = (n: TreeNodeData): string => shortened(n.item?.title ?? n.label);

const captionFor = (n: TreeNodeData, up: TreeNodeData | undefined): string =>
  n.item?.face?.kind === "queue" && up
    ? "Also in the queue of " + nameOf(up)
    : "Also under " + nameOf(n);

export function focusOn(
  all: readonly TreeNodeData[],
  id: string | undefined,
  hung?: Hung,
): Focus | undefined {
  const alone = (n: TreeNodeData): TreeNodeData => ({
    ...n,
    children:
      n.id === hung?.under
        ? (n.children ?? []).filter((k) => k.id === hung.id).map((k) => ({ ...k, children: [] }))
        : [],
  });
  const line = (id !== undefined && trail(all, id)) || all.slice(0, 1);
  const own = line.at(-1);
  if (!own) return undefined;
  const levels = line.map((n, i) =>
    (i === 0 ? all : (line[i - 1]?.children ?? [])).filter((k) => k !== n),
  );
  const children = own.children ?? [];
  const list = own.item?.face?.kind === "queue" && children.length > 0;
  let below: TreeNodeData = { ...own, children: children.map(alone) };
  for (let i = line.length - 2; i >= 0; i--) {
    below = {
      ...(line[i] as TreeNodeData),
      children: [below, ...(levels[i + 1] ?? []).map(alone)],
    };
  }
  const nested = [...(list ? [] : children), ...levels.flat()].some((n) => n.id === hung?.under);
  return {
    node: own.id,
    spine: line.map((n) => n.id),
    captions: new Map(line.map((n, i) => [n.id, captionFor(n, line[i - 1])])),
    beside: levels.flatMap((kin, i) =>
      kin.length > 0 ? [{ under: line[i - 1]?.id, ids: kin.map((n) => n.id) }] : [],
    ),
    children: list ? [] : children.map((n) => n.id),
    lines: list ? children.map((n) => n.id) : [],
    list,
    hung: nested ? hung : undefined,
    roots: [below, ...(levels[0] ?? []).map(alone)],
  };
}

interface Room {
  readonly narrow: boolean;
  readonly left: number;
  readonly large: number;
  readonly columns: number;
  readonly child: number;
  readonly small: number;
}

function roomIn(width: number, focus: Focus): Room {
  const whole = Math.max(280, width - 2 * EDGE - SPARE);
  const narrow = width < NARROW;
  const beside = focus.beside.length > 0 && !narrow;
  const side = Math.floor(Math.min(SMALL_MOST, Math.max(SMALL, whole * SMALL_PART)));
  const left = beside ? whole - side - ASIDE : whole;
  const inner = left - RAIL * 2;
  const columns = Math.max(
    1,
    Math.min(focus.children.length, Math.floor((inner + GAP) / (CHILD + GAP))),
  );
  const most = Math.floor((inner - (columns - 1) * GAP) / columns);
  const child = narrow ? most : Math.min(most, CHILD * 1.5);
  const small = narrow ? whole - RAIL * 2 : side;
  return {
    narrow,
    left,
    large: focus.list ? left : Math.min(left, LARGE_MOST),
    columns,
    child: Math.floor(child),
    small,
  };
}

export function dressOf(focus: Focus, width: number): (id: string) => PictureDress | undefined {
  const room = roomIn(width, focus);
  const all = new Map<string, PictureDress>();
  const ancestor = Math.min(room.left, room.narrow ? room.left : LARGE_MOST);
  for (const id of focus.spine) all.set(id, { size: "small", width: ancestor });
  for (const { ids } of focus.beside)
    for (const id of ids) all.set(id, { size: "small", width: room.small });
  for (const id of focus.children) all.set(id, { size: "middle", width: room.child });
  const loose = Math.min(room.large, CHILD * 1.3);
  for (const id of focus.lines) all.set(id, { size: "middle", width: loose });
  const over = focus.hung && all.get(focus.hung.under);
  if (focus.hung && over) all.set(focus.hung.id, { ...over, width: over.width - RAIL });
  all.set(focus.node, { size: "large", width: room.large });
  return (id) => all.get(id);
}

export function planOf(focus: Focus, width: number): PicturePlan {
  const room = roomIn(width, focus);
  return (sizeOf) => {
    const { hung } = focus;
    const spanOf: SizeOf = (id) => {
      const { width: wide, height } = sizeOf(id);
      const more = id === hung?.under ? GAP + sizeOf(hung.id).height : 0;
      return { width: wide, height: height + more };
    };
    const at = new Map<string, Point>();
    const knots: Knot[] = [];
    const bottomOf = (id: string): number => (at.get(id)?.y ?? 0) + sizeOf(id).height;
    let y = 0;
    focus.spine.forEach((id, i) => {
      at.set(id, { x: 0, y });
      const up = focus.spine[i - 1];
      if (up !== undefined) {
        const leg = [
          { x: RAIL, y: bottomOf(up) },
          { x: RAIL, y },
        ];
        knots.push({
          id: "spine " + id,
          ups: [up],
          downs: [id],
          joint: [],
          legs: [leg],
          apart: true,
        });
      }
      y += sizeOf(id).height + GAP * 1.5;
    });
    y = childrenUnder(focus, room, at, knots, sizeOf, spanOf);
    besideThem(focus, room, at, knots, sizeOf, spanOf, room.narrow ? y + GROUP : 0);
    const over = hung && at.get(hung.under);
    if (over) {
      const foot = over.y + sizeOf(hung.under).height;
      const to = { x: over.x + RAIL, y: foot + GAP };
      const mid = to.y + sizeOf(hung.id).height / 2;
      const x = over.x + RAIL / 2;
      at.set(hung.id, to);
      knots.push({
        id: "hung",
        ups: [hung.under],
        downs: [hung.id],
        joint: [],
        legs: [
          [
            { x, y: foot },
            { x, y: mid },
            { x: to.x, y: mid },
          ],
        ],
        apart: true,
      });
    }
    return { at, knots };
  };
}

type SizeOf = Parameters<PicturePlan>[0];

function childrenUnder(
  focus: Focus,
  room: Room,
  at: Map<string, Point>,
  knots: Knot[],
  sizeOf: SizeOf,
  spanOf: SizeOf,
): number {
  const from = (at.get(focus.node)?.y ?? 0) + sizeOf(focus.node).height;
  const legs: Point[][] = [];
  let y = from;
  for (let i = 0; i < focus.children.length; i += room.columns) {
    const row = focus.children.slice(i, i + room.columns);
    const bus = y + DROP / 2;
    const top = y + (room.columns === 1 ? GAP : DROP);
    row.forEach((id, column) => {
      const x = RAIL * 2 + column * (room.child + GAP);
      at.set(id, { x, y: top });
      const mid = top + Math.min(24, sizeOf(id).height / 2);
      const rail = { x: RAIL, y: from };
      legs.push(
        room.columns === 1
          ? [rail, { x: RAIL, y: mid }, { x, y: mid }]
          : [rail, { x: RAIL, y: bus }, { x: x + RAIL, y: bus }, { x: x + RAIL, y: top }],
      );
    });
    y = top + Math.max(...row.map((id) => spanOf(id).height));
  }
  if (legs.length > 0) {
    knots.push({
      id: "children",
      ups: [focus.node],
      downs: focus.children,
      joint: [],
      legs,
      apart: true,
    });
  }
  return y;
}

function besideThem(
  focus: Focus,
  room: Room,
  at: Map<string, Point>,
  knots: Knot[],
  sizeOf: SizeOf,
  spanOf: SizeOf,
  from: number,
): void {
  const x = room.narrow ? RAIL * 2 : room.left + ASIDE;
  let y = from;
  const groups = room.narrow ? [...focus.beside].reverse() : focus.beside;
  groups.forEach(({ under, ids }, i) => {
    const legs: Point[][] = [];
    const up = under === undefined ? undefined : at.get(under);
    const start = up && under !== undefined ? up.y + sizeOf(under).height / 2 : 0;
    if (!room.narrow) y = Math.max(y, start - 24);
    if (room.narrow && under !== undefined) {
      const text = focus.captions.get(under) ?? "";
      knots.push({
        id: "caption " + under,
        ups: [under],
        downs: [],
        joint: [],
        legs: [],
        caption: { text, x, y: y + CAPTION / 2 },
      });
      y += CAPTION;
    }
    const rail = x - ASIDE / 2 - ((LANE * i) % (ASIDE / 2)) + LANE;
    for (const id of ids) {
      at.set(id, { x, y });
      const mid = y + sizeOf(id).height / 2;
      if (up && under !== undefined && !room.narrow) {
        const out = up.x + sizeOf(under).width;
        legs.push([
          { x: out, y: start },
          { x: rail, y: start },
          { x: rail, y: mid },
          { x, y: mid },
        ]);
      }
      y += spanOf(id).height + GAP / 2;
    }
    if (legs.length > 0) {
      knots.push({
        id: "beside " + under,
        ups: [under as string],
        downs: ids,
        joint: [],
        legs,
        apart: true,
      });
    }
    y += GROUP;
  });
}
