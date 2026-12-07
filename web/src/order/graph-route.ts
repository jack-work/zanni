import type { EdgeKind } from "./graph";

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Pt {
  readonly x: number;
  readonly y: number;
}

export interface Wire {
  readonly a: string;
  readonly b: string;
  readonly kind: EdgeKind;
  readonly label: string;
}

export interface Route {
  readonly d: string;
  readonly lp: Pt | undefined;
  readonly samples: readonly Pt[];
}

type Side = "top" | "bottom" | "left" | "right";

type Cubic = readonly [Pt, Pt, Pt, Pt];

interface Rect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

interface End {
  readonly pt: Pt;
  readonly n: Pt;
}

export const PAD = 12;
const FILLET = 14;
const BEND = 36;
const KAPPA = 0.5523;
const EPS = 1e-6;
const SAMPLES = 20;
const BOW = 18;
const UNNATURAL = 90;
const KIND_RANK: Record<EdgeKind, number> = { under: 0, formunder: 1, target: 2, study: 3, lease: 4, flow: 5 };

const SIDE_NORMAL: Record<Side, Pt> = { top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
const SIDES: readonly Side[] = ["bottom", "top", "right", "left"];

const rectOf = (b: Box, by: number): Rect => ({ x0: b.x - by, y0: b.y - by, x1: b.x + b.w + by, y1: b.y + b.h + by });
const centre = (b: Box): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const dist = (p: Pt, q: Pt): number => Math.hypot(p.x - q.x, p.y - q.y);
const add = (p: Pt, q: Pt, k = 1): Pt => ({ x: p.x + q.x * k, y: p.y + q.y * k });
const lerp = (p: Pt, q: Pt, t: number): Pt => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
const round = (n: number): number => Math.round(n * 10) / 10;

export function crossesRect(p: Pt, q: Pt, r: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const clip = (pn: number, qn: number): boolean => {
    if (Math.abs(pn) < EPS) return qn > EPS;
    const t = qn / pn;
    if (pn < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return clip(-dx, p.x - r.x0) && clip(dx, r.x1 - p.x) && clip(-dy, p.y - r.y0) && clip(dy, r.y1 - p.y) && t1 - t0 > EPS;
}

const inside = (p: Pt, r: Rect): boolean => p.x > r.x0 + EPS && p.x < r.x1 - EPS && p.y > r.y0 + EPS && p.y < r.y1 - EPS;

function cubicAt(c: Cubic, t: number): Pt {
  const u = 1 - t;
  const [p0, p1, p2, p3] = c;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

function sample(path: readonly Cubic[]): Pt[] {
  const out: Pt[] = [];
  for (const c of path) for (let i = 0; i <= SAMPLES; i++) out.push(cubicAt(c, i / SAMPLES));
  return out;
}

function lineAsCubic(p: Pt, q: Pt): Cubic {
  return [p, lerp(p, q, 1 / 3), lerp(p, q, 2 / 3), q];
}

function pathLength(points: readonly Pt[]): number {
  let n = 0;
  for (let i = 1; i < points.length; i++) n += dist(points[i - 1]!, points[i]!);
  return n;
}

function turns(points: readonly Pt[]): number {
  let sum = 0;
  for (let i = 1; i + 1 < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const c = points[i + 1]!;
    const u = { x: b.x - a.x, y: b.y - a.y };
    const v = { x: c.x - b.x, y: c.y - b.y };
    const lu = Math.hypot(u.x, u.y);
    const lv = Math.hypot(v.x, v.y);
    if (lu < EPS || lv < EPS) continue;
    const cos = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (lu * lv)));
    sum += Math.acos(cos) / (Math.PI / 2);
  }
  return sum;
}

function simplify(points: readonly Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && dist(last, p) < EPS) continue;
    out.push(p);
  }
  for (let i = 1; i + 1 < out.length; ) {
    const a = out[i - 1]!;
    const b = out[i]!;
    const c = out[i + 1]!;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
    if (Math.abs(cross) < 1e-3 && dot > 0) out.splice(i, 1);
    else i++;
  }
  return out;
}

function rounded(points: readonly Pt[]): Cubic[] {
  const pts = simplify(points);
  const out: Cubic[] = [];
  let at = pts[0]!;
  for (let i = 1; i < pts.length; i++) {
    const v = pts[i]!;
    const next = pts[i + 1];
    if (!next) {
      out.push(lineAsCubic(at, v));
      break;
    }
    const d1 = dist(at, v);
    const d2 = dist(v, next);
    const r = Math.min(FILLET, d1 / 2, d2 / 2);
    const a = lerp(v, at, r / d1);
    const b = lerp(v, next, r / d2);
    out.push(lineAsCubic(at, a));
    out.push([a, lerp(a, v, KAPPA), lerp(b, v, KAPPA), b]);
    at = b;
  }
  return out;
}

function pathData(path: readonly Cubic[]): string {
  const first = path[0]![0];
  return "M" + round(first.x) + "," + round(first.y) + path.map((c) => " C" + [c[1], c[2], c[3]].map((p) => round(p.x) + "," + round(p.y)).join(" ")).join("");
}

export const ROUTE_BUDGET = 5_000_000;
const CELL = 96;
const REACH = 480;

export interface Meter {
  spent: number;
}

class Grid {
  private readonly cells = new Map<number, number[]>();
  private readonly stamp: number[];
  private tick = 0;

  constructor(
    readonly rects: readonly Rect[],
    private readonly meter: Meter = { spent: 0 },
  ) {
    this.stamp = new Array<number>(rects.length).fill(0);
    rects.forEach((r, i) => {
      for (let cx = Math.floor(r.x0 / CELL); cx <= Math.floor(r.x1 / CELL); cx++)
        for (let cy = Math.floor(r.y0 / CELL); cy <= Math.floor(r.y1 / CELL); cy++) {
          const k = this.key(cx, cy);
          const list = this.cells.get(k);
          if (list) list.push(i);
          else this.cells.set(k, [i]);
        }
    });
  }

  private key(cx: number, cy: number): number {
    return (cx + 32768) * 65536 + (cy + 32768);
  }

  near(x0: number, y0: number, x1: number, y1: number, hit: (i: number) => boolean): boolean {
    const t = ++this.tick;
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
        this.meter.spent++;
        const list = this.cells.get(this.key(cx, cy));
        if (!list) continue;
        this.meter.spent += list.length;
        for (const i of list) {
          if (this.stamp[i] === t) continue;
          this.stamp[i] = t;
          if (hit(i)) return true;
        }
      }
    return false;
  }

  crossed(p: Pt, q: Pt, skip?: (i: number) => boolean): boolean {
    const test = (i: number): boolean => !skip?.(i) && crossesRect(p, q, this.rects[i]!);
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / CELL));
    let a = p;
    for (let s = 1; s <= steps; s++) {
      const b = s === steps ? q : { x: p.x + (dx * s) / steps, y: p.y + (dy * s) / steps };
      if (this.near(Math.min(a.x, b.x) - EPS, Math.min(a.y, b.y) - EPS, Math.max(a.x, b.x) + EPS, Math.max(a.y, b.y) + EPS, test)) return true;
      a = b;
    }
    return false;
  }
}

class Heap {
  private readonly items: [number, number][] = [];
  push(cost: number, id: number): void {
    const a = this.items;
    a.push([cost, id]);
    let i = a.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (a[up]![0] <= a[i]![0]) break;
      [a[up], a[i]] = [a[i]!, a[up]!];
      i = up;
    }
  }
  pop(): [number, number] | undefined {
    const a = this.items;
    if (a.length === 0) return undefined;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l]![0] < a[m]![0]) m = l;
        if (r < a.length && a[r]![0] < a[m]![0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return top;
  }
}

class Field {
  readonly padded: Grid;
  readonly tight: Grid;
  readonly ids: readonly string[];
  readonly corners: Pt[] = [];
  private readonly links: ([number, number][] | undefined)[] = [];
  private cornerGrid: Grid;

  constructor(
    boxes: ReadonlyMap<string, Box>,
    private readonly meter: Meter,
  ) {
    this.ids = [...boxes.keys()];
    const padded = [...boxes.values()].map((box) => rectOf(box, PAD));
    this.padded = new Grid(padded, meter);
    this.tight = new Grid([...boxes.values()].map((box) => rectOf(box, 6)), meter);
    padded.forEach((r, ri) => {
      for (const p of [{ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y0 }, { x: r.x1, y: r.y1 }, { x: r.x0, y: r.y1 }]) {
        if (!this.padded.near(p.x, p.y, p.x, p.y, (i) => i !== ri && inside(p, padded[i]!))) this.corners.push(p);
      }
    });
    this.cornerGrid = new Grid(
      this.corners.map((p) => ({ x0: p.x, y0: p.y, x1: p.x, y1: p.y })),
      meter,
    );
  }

  clear(p: Pt, q: Pt): boolean {
    return !this.padded.crossed(p, q);
  }

  private nearCorners(p: Pt, reach: number): number[] {
    const out: number[] = [];
    this.cornerGrid.near(p.x - reach, p.y - reach, p.x + reach, p.y + reach, (j) => {
      out.push(j);
      return false;
    });
    return out.sort((x, y) => x - y);
  }

  private visible(p: Pt, self: number): [number, number][] {
    const out: [number, number][] = [];
    for (const j of this.nearCorners(p, REACH)) if (j !== self && this.clear(p, this.corners[j]!)) out.push([j, dist(p, this.corners[j]!)]);
    if (out.length > 0) return out;
    for (let j = 0; j < this.corners.length; j++) if (j !== self && this.clear(p, this.corners[j]!)) out.push([j, dist(p, this.corners[j]!)]);
    return out;
  }

  linksOf(i: number): [number, number][] {
    const held = this.links[i];
    if (held) return held;
    const out = this.visible(this.corners[i]!, i);
    this.links[i] = out;
    return out;
  }

  shortest(from: Pt, to: Pt, limit: number): Pt[] | undefined {
    if (this.clear(from, to)) return [from, to];
    const n = this.corners.length;
    const S = n;
    const T = n + 1;
    const at = (i: number): Pt => (i === S ? from : i === T ? to : this.corners[i]!);
    const fromS = this.visible(from, -1);
    const toT = new Map(this.visible(to, -1));
    const best = new Map<number, number>([[S, 0]]);
    const prev = new Map<number, number>();
    const heap = new Heap();
    const h = (i: number): number => dist(at(i), to);
    heap.push(h(S), S);
    for (let it = heap.pop(); it; it = heap.pop()) {
      if (this.meter.spent > limit) return undefined;
      const [f, u] = it;
      const cost = best.get(u)!;
      if (f > cost + h(u) + EPS) continue;
      if (u === T) break;
      const step = (v: number, w: number): void => {
        if (cost + w < (best.get(v) ?? Infinity) - EPS) {
          best.set(v, cost + w);
          prev.set(v, u);
          heap.push(cost + w + h(v), v);
        }
      };
      if (u === S) for (const [v, w] of fromS) step(v, w);
      else {
        for (const [v, w] of this.linksOf(u)) step(v, w);
        const last = toT.get(u);
        if (last !== undefined) step(T, last);
      }
    }
    if (!best.has(T)) return undefined;
    const out: Pt[] = [];
    for (let i: number | undefined = T; i !== undefined; i = prev.get(i)) out.push(at(i));
    return out.reverse();
  }
}

function endOf(box: Box, side: Side, offset: number): End {
  const n = SIDE_NORMAL[side];
  const c = centre(box);
  if (side === "top") return { pt: { x: c.x + offset, y: box.y }, n };
  if (side === "bottom") return { pt: { x: c.x + offset, y: box.y + box.h }, n };
  if (side === "left") return { pt: { x: box.x, y: c.y + offset }, n };
  return { pt: { x: box.x + box.w, y: c.y + offset }, n };
}

interface Plan {
  readonly path: readonly Cubic[];
  readonly cost: number;
}

function bow(ea: End, eb: End): Cubic {
  const k = Math.max(20, Math.min(140, dist(ea.pt, eb.pt) * 0.45));
  return [ea.pt, add(ea.pt, ea.n, k), add(eb.pt, eb.n, k), eb.pt];
}

function plan(field: Field, boxes: ReadonlyMap<string, Box>, a: string, b: string, ea: End, eb: End, limit: number): Plan | undefined {
  const ends = (i: number): boolean => field.ids[i] === a || field.ids[i] === b;
  const clearOf = (path: readonly Cubic[]): boolean => {
    const pts = sample(path);
    for (let i = 1; i < pts.length; i++) if (field.tight.crossed(pts[i - 1]!, pts[i]!, ends)) return false;
    return true;
  };
  const smooth = bow(ea, eb);
  const away = (box: Box, e: End): boolean => {
    const c = centre(box);
    return (e.pt.x - c.x) * e.n.x + (e.pt.y - c.y) * e.n.y >= 0;
  };
  const lo = { x: Math.min(ea.pt.x, eb.pt.x) - BOW, y: Math.min(ea.pt.y, eb.pt.y) - BOW };
  const hi = { x: Math.max(ea.pt.x, eb.pt.x) + BOW, y: Math.max(ea.pt.y, eb.pt.y) + BOW };
  const tight = (path: readonly Cubic[]): boolean => sample(path).every((p) => p.x >= lo.x && p.x <= hi.x && p.y >= lo.y && p.y <= hi.y);
  if (away(boxes.get(a)!, ea) && away(boxes.get(b)!, eb) && tight([smooth]) && clearOf([smooth])) return { path: [smooth], cost: pathLength(sample([smooth])) };
  const stubA = add(ea.pt, ea.n, PAD);
  const stubB = add(eb.pt, eb.n, PAD);
  const via = field.shortest(stubA, stubB, limit);
  if (!via) return undefined;
  const points = [ea.pt, ...via, eb.pt];
  const path = rounded(points);
  return { path, cost: pathLength(points) + BEND * turns(points) + 24 };
}

function labelAt(path: readonly Cubic[], text: string, bare: Grid): Pt | undefined {
  if (!text) return undefined;
  const pts = sample(path);
  const total = pathLength(pts);
  const width = text.length * 6.6 + 8;
  const free = (p: Pt): boolean => {
    const r: Rect = { x0: p.x - width / 2, y0: p.y - 9, x1: p.x + width / 2, y1: p.y + 9 };
    return !bare.near(r.x0, r.y0, r.x1, r.y1, (i) => {
      const o = bare.rects[i]!;
      return r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0;
    });
  };
  const at = (fraction: number): Pt => {
    let left = total * fraction;
    for (let i = 1; i < pts.length; i++) {
      const d = dist(pts[i - 1]!, pts[i]!);
      if (left <= d || i === pts.length - 1) return lerp(pts[i - 1]!, pts[i]!, d === 0 ? 0 : Math.min(1, left / d));
      left -= d;
    }
    return pts[pts.length - 1]!;
  };
  for (const f of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) {
    const p = at(f);
    if (free(p)) return { x: round(p.x), y: round(p.y) };
  }
  const p = at(0.5);
  return { x: round(p.x), y: round(p.y) };
}

function natural(a: Box, b: Box): [Side, Side][] {
  if (b.y >= a.y + a.h) return [["bottom", "top"]];
  if (a.y >= b.y + b.h) return [["top", "bottom"]];
  if (b.x >= a.x + a.w) return [["right", "left"]];
  if (a.x >= b.x + b.w) return [["left", "right"]];
  return [];
}

function candidates(from: Box, to: Box): Side[] {
  const c = centre(from);
  const t = centre(to);
  const v = { x: t.x - c.x, y: t.y - c.y };
  const len = Math.hypot(v.x, v.y) || 1;
  return SIDES.filter((s) => (SIDE_NORMAL[s].x * v.x + SIDE_NORMAL[s].y * v.y) / len > -0.01);
}

export function routeWires(boxes: ReadonlyMap<string, Box>, wires: readonly Wire[], budget = ROUTE_BUDGET, meter: Meter = { spent: 0 }): Route[] {
  const searchBudget = (budget * 4) / 5;
  const field = new Field(boxes, meter);
  const routed: boolean[] = [];
  const bare = new Grid([...boxes.values()].map((box) => rectOf(box, 0)));
  const chosen: { sa: Side; sb: Side }[] = [];
  const fallback = (w: Wire): { sa: Side; sb: Side } => {
    const a = boxes.get(w.a)!;
    const b = boxes.get(w.b)!;
    const dy = centre(b).y - centre(a).y;
    return dy >= 0 ? { sa: "bottom", sb: "top" } : { sa: "top", sb: "bottom" };
  };

  wires.forEach((w) => {
    const a = boxes.get(w.a);
    const b = boxes.get(w.b);
    if (!a || !b || w.a === w.b) {
      chosen.push({ sa: "bottom", sb: "top" });
      routed.push(false);
      return;
    }
    if (meter.spent > searchBudget) {
      const [sides] = natural(a, b);
      chosen.push(sides ? { sa: sides[0], sb: sides[1] } : fallback(w));
      routed.push(false);
      return;
    }
    let best: { sa: Side; sb: Side; cost: number } | undefined;
    for (const sa of candidates(a, b)) {
      for (const sb of candidates(b, a)) {
        const p = plan(field, boxes, w.a, w.b, endOf(a, sa, 0), endOf(b, sb, 0), searchBudget);
        const cost = p ? p.cost + (natural(a, b).some(([x, y]) => x === sa && y === sb) ? 0 : UNNATURAL) : Infinity;
        if (p && (!best || cost < best.cost - 1e-6)) best = { sa, sb, cost };
      }
    }
    chosen.push(best ?? fallback(w));
    routed.push(meter.spent <= searchBudget);
  });

  const lanes = new Map<string, { index: number; key: number; rank: number; end: "a" | "b" }[]>();
  wires.forEach((w, index) => {
    const a = boxes.get(w.a);
    const b = boxes.get(w.b);
    if (!a || !b || w.a === w.b) return;
    const sides = chosen[index]!;
    const put = (id: string, side: Side, other: Box, end: "a" | "b"): void => {
      const o = centre(other);
      const key = side === "top" || side === "bottom" ? o.x : o.y;
      const slot = id + "|" + side;
      const item = { index, key, rank: KIND_RANK[w.kind], end };
      const list = lanes.get(slot);
      if (list) list.push(item);
      else lanes.set(slot, [item]);
    };
    put(w.a, sides.sa, b, "a");
    put(w.b, sides.sb, a, "b");
  });
  const offsets = new Map<string, number>();
  for (const [slot, list] of lanes) {
    const [id, side] = [slot.slice(0, slot.lastIndexOf("|")), slot.slice(slot.lastIndexOf("|") + 1) as Side];
    const box = boxes.get(id)!;
    const span = side === "top" || side === "bottom" ? box.w : box.h;
    list.sort((p, q) => p.key - q.key || p.rank - q.rank || p.index - q.index);
    const step = list.length > 1 ? Math.min(16, (span - 28) / (list.length - 1)) : 0;
    list.forEach((item, i) => offsets.set(item.index + "|" + item.end, (i - (list.length - 1) / 2) * step));
  }

  return wires.map((w, index) => {
    const a = boxes.get(w.a);
    const b = boxes.get(w.b);
    if (!a || !b || w.a === w.b) return { d: "M0,0 C0,0 0,0 0,0", lp: undefined, samples: [] };
    const sides = chosen[index]!;
    const ea = endOf(a, sides.sa, offsets.get(index + "|a") ?? 0);
    const eb = endOf(b, sides.sb, offsets.get(index + "|b") ?? 0);
    const planned = routed[index] && meter.spent <= budget ? plan(field, boxes, w.a, w.b, ea, eb, budget) : undefined;
    const p = planned ?? (routed[index] && meter.spent <= budget ? { path: rounded([ea.pt, eb.pt]), cost: 0 } : { path: [bow(ea, eb)], cost: 0 });
    return { d: pathData(p.path), lp: labelAt(p.path, w.label, bare), samples: sample(p.path) };
  });
}
