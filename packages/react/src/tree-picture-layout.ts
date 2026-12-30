export type PictureLayout = "auto" | "down" | "across";

export interface PictureLook {
  readonly layout: PictureLayout;
  readonly indent: number;
  readonly widthOf: (id: string) => number;
  readonly heightOf: (id: string) => number;
  readonly layoutOf?: (id: string) => PictureLayout | undefined;
  readonly isList?: (id: string) => boolean;
}

export interface Box {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export type Places = Readonly<Record<string, Point>>;

export interface Knot {
  readonly id: string;
  readonly ups: readonly string[];
  readonly downs: readonly string[];
  readonly joint: readonly Point[];
  readonly legs: readonly (readonly Point[])[];
  readonly apart?: boolean;
  readonly far?: boolean;
  readonly loose?: boolean;
  readonly caption?: Point & { readonly text: string };
}

export interface TiedKnot extends Knot {
  readonly still: boolean;
  readonly strays: readonly boolean[];
}

export interface Planned {
  readonly at: ReadonlyMap<string, Point>;
  readonly knots: readonly Knot[];
}

export type PicturePlan = (sizeOf: (id: string) => { readonly width: number; readonly height: number }) => Planned;

export interface Laid {
  readonly knots?: ReadonlyMap<string, TiedKnot>;
  readonly nodes: readonly Box[];
  readonly byId: ReadonlyMap<string, Box>;
  readonly under: ReadonlyMap<string, readonly string[]>;
  readonly parent: ReadonlyMap<string, string>;
  readonly falls: ReadonlyMap<string, number>;
  readonly turns: ReadonlyMap<string, number>;
  readonly at: ReadonlyMap<string, Point>;
  readonly width: number;
  readonly height: number;
}

interface Row {
  readonly id: string;
  readonly parent: string | undefined;
}

interface Block {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly cardX: number;
  readonly kids: readonly { readonly block: Block; readonly x: number; readonly y: number }[];
}

export const ACROSS_MOST = 6;
export const LEAVES_IN_TWO = 6;
export const LEAVES_IN_THREE = 15;
const EDGE = 24;
const GAP = 9;
const ASIDE = 18;
const DROP = 34;
const CLEAR = 9;
const COVERED = 0.4;
const NOWHERE: Point = { x: 0, y: 0 };

function placeAll(rows: readonly Row[], look: PictureLook, under: ReadonlyMap<string, readonly string[]>, falls: Map<string, number>, turns: Map<string, number>): Map<string, Point> {
  const layoutAt = (id: string | undefined): PictureLayout => (id !== undefined && look.layoutOf?.(id)) || look.layout;
  const downwards = (kids: readonly string[], id?: string): boolean => {
    const layout = layoutAt(id);
    return layout === "auto" ? kids.length > ACROSS_MOST : layout === "down";
  };
  const measure = (id: string, atLeft: boolean): Block => {
    const kids = under.get(id) ?? [];
    const own = look.heightOf(id);
    const wide = look.widthOf(id);
    if (kids.length === 0) return { id, width: wide, height: own, cardX: 0, kids: [] };
    if (look.isList?.(id)) return { id, width: wide, height: own, cardX: 0, kids: kids.map((kid) => ({ block: measure(kid, true), x: look.indent, y: own + GAP })) };
    if (downwards(kids, id)) {
      falls.set(id, look.indent / 2);
      let y = own;
      let runTop = own;
      let width = wide;
      const leaf = (kid: string): boolean => !under.has(kid);
      const leaves = kids.filter(leaf);
      const columns = layoutAt(id) !== "auto" || leaves.length < LEAVES_IN_TWO ? 1 : leaves.length < LEAVES_IN_THREE ? 2 : 3;
      const pitch = look.indent + Math.max(0, ...leaves.map(look.widthOf));
      let ends: number[] = [];
      const hung = kids.map((kid, i) => {
        const block = measure(kid, true);
        const inRow = columns > 1 && leaf(kid);
        if (!inRow || i === 0 || !leaf(kids[i - 1] as string)) ends = [];
        const full = ends.length === columns;
        const nth = ends.length;
        const column = !inRow ? 0 : full ? ends.indexOf(Math.min(...ends)) : nth;
        const top = inRow && nth > 0 && !full ? runTop : inRow && full ? (ends[column] as number) : y;
        if (nth === 0) runTop = top;
        if (column > 0) turns.set(kid, runTop + GAP / 2);
        const at = { block, x: look.indent + column * pitch, y: top + GAP };
        ends[column] = at.y + block.height;
        y = Math.max(y, at.y + block.height);
        width = Math.max(width, at.x + block.width);
        return at;
      });
      return { id, width, height: y, cardX: 0, kids: hung };
    }
    let x = 0;
    let tall = 0;
    const row = kids.map((kid, i) => {
      const block = measure(kid, atLeft && i === 0);
      const at = { block, x, y: own + DROP };
      x += block.width + ASIDE;
      tall = Math.max(tall, block.height);
      return at;
    });
    const middleOf = ({ block, x: from }: Block["kids"][number]) => from + block.cardX + look.widthOf(block.id) / 2;
    const middle = (middleOf(row[0]!) + middleOf(row.at(-1)!)) / 2 - wide / 2;
    const cardX = atLeft ? 0 : Math.max(0, middle);
    const aside = atLeft ? 0 : cardX - middle;
    const hung = row.map((kid) => ({ ...kid, x: kid.x + aside }));
    return { id, width: Math.max(aside + x - ASIDE, cardX + wide), height: own + DROP + tall, cardX, kids: hung };
  };
  const at = new Map<string, Point>();
  const put = (block: Block, x: number, y: number) => {
    at.set(block.id, { x: x + block.cardX, y });
    for (const kid of block.kids) put(kid.block, x + kid.x, y + kid.y);
  };
  const roots = rows.filter((r) => r.parent === undefined).map((r) => r.id);
  const column = downwards(roots);
  let x = 0;
  let y = 0;
  for (const root of roots) {
    const block = measure(root, column);
    put(block, x, y);
    if (column) y += block.height + GAP * 2;
    else x += block.width + ASIDE;
  }
  return at;
}

export function layPicture(rows: readonly Row[], look: PictureLook, places: Places = {}, plan?: PicturePlan): Laid {
  const under = new Map<string, string[]>();
  const parent = new Map<string, string>();
  for (const r of rows) {
    if (r.parent === undefined) continue;
    parent.set(r.id, r.parent);
    const kids = under.get(r.parent);
    if (kids) kids.push(r.id);
    else under.set(r.parent, [r.id]);
  }
  const falls = new Map<string, number>();
  const turns = new Map<string, number>();
  const planned = plan?.((id) => ({ width: look.widthOf(id), height: look.heightOf(id) }));
  const tidy = planned?.at ?? placeAll(rows, look, under, falls, turns);
  const only = rows.length - parent.size === 1;
  const moved = new Map<string, Point>();
  let left = Infinity;
  let top = Infinity;
  let right = 0;
  let bottom = 0;
  for (const r of rows) {
    const own = tidy.get(r.id) ?? NOWHERE;
    const up = r.parent === undefined ? undefined : { was: tidy.get(r.parent) ?? NOWHERE, now: moved.get(r.parent)! };
    const kept = up || !only ? places[r.id] : undefined;
    const base = up?.now ?? { x: 0, y: 0 };
    const off = kept ?? { x: own.x - (up?.was.x ?? 0), y: own.y - (up?.was.y ?? 0) };
    const at = { x: base.x + off.x, y: base.y + off.y };
    moved.set(r.id, at);
    left = Math.min(left, at.x);
    top = Math.min(top, at.y);
  }
  const nodes = rows.map((r) => {
    const at = moved.get(r.id)!;
    const box = { id: r.id, x: Math.round(at.x - left + EDGE), y: Math.round(at.y - top + EDGE), width: look.widthOf(r.id), height: look.heightOf(r.id) };
    right = Math.max(right, box.x + box.width);
    bottom = Math.max(bottom, box.y + box.height);
    return box;
  });
  const loose = rows.flatMap((r): Knot[] => (r.parent === undefined || tidy.has(r.id) ? [] : [{ id: "loose " + r.id, ups: [r.parent], downs: [r.id], joint: [], legs: [[]], apart: true }]));
  const knots = planned && new Map([...planned.knots, ...loose].map((k) => [k.id, tied(k, tidy, moved, { x: EDGE - left, y: EDGE - top })]));
  return { nodes, byId: new Map(nodes.map((n) => [n.id, n])), under, parent, falls, turns, at: moved, ...(knots && { knots }), width: right + EDGE, height: bottom + EDGE };
}

function tied(knot: Knot, tidy: ReadonlyMap<string, Point>, moved: ReadonlyMap<string, Point>, edge: Point): TiedKnot {
  const moves = [...knot.ups, ...knot.downs].map((id) => {
    const was = tidy.get(id);
    const now = moved.get(id)!;
    return was ? { x: now.x - was.x, y: now.y - was.y } : { x: Infinity, y: Infinity };
  });
  const by = moves[0] ?? { x: 0, y: 0 };
  const along = moves.map((m) => Math.abs(m.x - by.x) < 1 && Math.abs(m.y - by.y) < 1);
  const still = !knot.far && !knot.loose && along.every(Boolean);
  const strays = along.slice(knot.ups.length).map((goes) => !goes);
  const shift = (points: readonly Point[]) => points.map((p) => ({ x: Math.round(p.x + by.x + edge.x), y: Math.round(p.y + by.y + edge.y) }));
  return { ...knot, joint: shift(knot.joint), legs: knot.legs.map(shift), ...(knot.caption && { caption: { ...knot.caption, ...shift([knot.caption])[0] } }), still, strays };
}

export function retie(knot: Knot, boxOf: (id: string) => Box): Pick<Knot, "joint" | "legs"> {
  const [a, b] = knot.ups.map(boxOf).sort((p, q) => p.x - q.x) as [Box, Box | undefined];
  const middle = (box: Box): number => box.y + box.height / 2;
  const beside = b !== undefined && b.x - a.x - a.width >= CLEAR / 2 && Math.abs(middle(a) - middle(b)) < Math.max(a.height, b.height);
  const own = beside ? a : boxOf(knot.ups[0] as string);
  const turn = beside ? (a.x + a.width + b.x) / 2 : own.x + own.width / 2;
  const port = { x: turn, y: beside ? Math.max(middle(a), middle(b)) : own.y + own.height };
  const other = b && (own.id === a.id ? b : a);
  const joint = beside
    ? [{ x: a.x + a.width, y: middle(a) }, { x: turn, y: middle(a) }, { x: turn, y: middle(b) }, { x: b.x, y: middle(b) }]
    : other
      ? route(own, other, undefined)
      : [];
  const foot = beside ? Math.max(a.y + a.height, b.y + b.height) : port.y;
  const from: Box = { id: knot.id, x: port.x, y: port.y, width: 0, height: foot - port.y };
  const legs = knot.downs.map((id) => {
    const leg = route(from, boxOf(id), undefined);
    return leg.length > 0 && leg[0]?.y === foot && foot > port.y ? [port, ...leg] : leg;
  });
  return { joint, legs };
}

export function coveredBy(laid: Laid, id: string, by: Point, out: ReadonlySet<string>): string | undefined {
  const own = laid.byId.get(id);
  if (!own) return undefined;
  let most = COVERED;
  let best: string | undefined;
  for (const box of laid.nodes) {
    if (out.has(box.id)) continue;
    const wide = Math.min(own.x + by.x + own.width, box.x + box.width) - Math.max(own.x + by.x, box.x);
    const tall = Math.min(own.y + by.y + own.height, box.y + box.height) - Math.max(own.y + by.y, box.y);
    if (wide <= 0 || tall <= 0) continue;
    const part = (wide * tall) / Math.min(own.width * own.height, box.width * box.height);
    if (part > most) [most, best] = [part, box.id];
  }
  return best;
}

export function ranksOf(laid: Laid, placed: readonly string[]): ReadonlyMap<string, number> {
  const own = new Map(placed.map((id, i) => [id, i + 1]));
  const ranks = new Map<string, number>();
  const put = (id: string, above: number) => {
    const rank = Math.max(own.get(id) ?? 0, above);
    if (rank > 0) ranks.set(id, rank);
    for (const kid of laid.under.get(id) ?? []) put(kid, rank);
  };
  for (const { id } of laid.nodes) if (!laid.parent.has(id)) put(id, 0);
  return ranks;
}

export function stayingPut(before: Laid, now: Laid, list: string, placed: readonly string[]): Record<string, Point> {
  const stay: Record<string, Point> = {};
  const [was, is] = [before.at.get(list), now.at.get(list)];
  if (!was || !is) return stay;
  for (const id of placed) {
    const up = now.parent.get(id);
    const [old, base] = [before.at.get(id), up === undefined ? undefined : now.at.get(up)];
    if (!old || !base || before.parent.get(id) === up) continue;
    stay[id] = { x: old.x - was.x + is.x - base.x, y: old.y - was.y + is.y - base.y };
  }
  return stay;
}

export function branchOf(laid: Laid, id: string): ReadonlySet<string> {
  const branch = new Set([id]);
  for (const one of branch) for (const kid of laid.under.get(one) ?? []) branch.add(kid);
  return branch;
}

export function route(up: Box, down: Box, falls: number | undefined, turn?: number): readonly Point[] {
  const foot = up.y + up.height;
  const level = down.y + down.height / 2;
  const rail = up.x + (falls ?? 0);
  const gutter = down.x - (falls ?? 0);
  if (turn !== undefined && gutter > rail && level > up.y + turn) {
    const bus = up.y + turn;
    return [{ x: rail, y: foot }, { x: rail, y: bus }, { x: gutter, y: bus }, { x: gutter, y: level }, { x: down.x, y: level }];
  }
  if (falls !== undefined && down.x >= rail + 8 && level > foot + 6) {
    return [{ x: rail, y: foot }, { x: rail, y: level }, { x: down.x, y: level }];
  }
  const from = up.x + up.width / 2;
  const to = down.x + down.width / 2;
  if (down.y >= foot + CLEAR) {
    const bus = falls !== undefined ? (foot + down.y) / 2 : Math.min(foot + DROP / 2, (foot + down.y) / 2);
    return [{ x: from, y: foot }, { x: from, y: bus }, { x: to, y: bus }, { x: to, y: down.y }];
  }
  const middle = up.y + up.height / 2;
  if (down.x >= up.x + up.width + CLEAR || down.x + down.width <= up.x - CLEAR) {
    const right = down.x > up.x;
    const out = right ? up.x + up.width : up.x;
    const into = right ? down.x : down.x + down.width;
    const turn = (out + into) / 2;
    return [{ x: out, y: middle }, { x: turn, y: middle }, { x: turn, y: level }, { x: into, y: level }];
  }
  if (down.y + down.height <= up.y - CLEAR) {
    const under = down.y + down.height;
    const bus = (up.y + under) / 2;
    return [{ x: from, y: up.y }, { x: from, y: bus }, { x: to, y: bus }, { x: to, y: under }];
  }
  return [];
}

const TIP = 7;
const TIP_HALF = 4;

export function strokeOf(points: readonly Point[]): string {
  return points.map((p, i) => (i ? "L" : "M") + p.x + "," + p.y).join("");
}

export function tipOf(points: readonly Point[]): string {
  const end = points.at(-1);
  const before = points.at(-2);
  if (!end || !before) return "";
  const x = Math.sign(end.x - before.x);
  const y = Math.sign(end.y - before.y);
  const back = { x: end.x - x * TIP, y: end.y - y * TIP };
  return `M${end.x},${end.y}L${back.x + y * TIP_HALF},${back.y + x * TIP_HALF}L${back.x - y * TIP_HALF},${back.y - x * TIP_HALF}Z`;
}

export function forksOf(routes: readonly (readonly Point[])[]): readonly Point[] {
  const forks = new Map<string, Point>();
  for (const points of routes) {
    points.slice(1, -1).forEach((p) => {
      const ends = new Set<string>();
      for (const other of routes) {
        for (let i = 1; i < other.length; i++) {
          const a = other[i - 1]!;
          const b = other[i]!;
          const upright = a.x === b.x && a.x === p.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);
          const flat = a.y === b.y && a.y === p.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x);
          if (upright && Math.min(a.y, b.y) < p.y) ends.add("up");
          if (upright && Math.max(a.y, b.y) > p.y) ends.add("down");
          if (flat && Math.min(a.x, b.x) < p.x) ends.add("left");
          if (flat && Math.max(a.x, b.x) > p.x) ends.add("right");
        }
      }
      if (ends.size > 2) forks.set(p.x + "," + p.y, p);
    });
  }
  return [...forks.values()];
}
