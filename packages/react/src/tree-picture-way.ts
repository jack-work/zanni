import type { Box, Point } from "./tree-picture-layout";

const ASIDE = 6;
const BELOW = 10;
const CLEAR = 3;
const TURN = 40;
const LOWER = 0.72;

interface Port {
  readonly at: Point;
  readonly out: Point;
}

const portsOf = (box: Box): readonly Port[] => {
  const y = Math.round(box.y + box.height * LOWER);
  return [
    { at: { x: box.x, y }, out: { x: box.x - ASIDE, y } },
    { at: { x: box.x + box.width, y }, out: { x: box.x + box.width + ASIDE, y } },
  ];
};

const inOrder = (values: Iterable<number>): readonly number[] => [...new Set(values)].sort((a, b) => a - b);

function bare(points: readonly Point[]): readonly Point[] {
  return points.filter((p, i) => {
    const a = points[i - 1];
    const b = points[i + 1];
    return !a || !b || !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
  });
}

export function wayBetween(from: Box, to: Box, cards: readonly Box[]): readonly Point[] | undefined {
  const starts = portsOf(from);
  const ends = portsOf(to);
  const outs = [...starts, ...ends].map((p) => p.out);
  const xs = inOrder([...cards.flatMap((c) => [c.x - ASIDE, c.x + c.width + ASIDE]), ...outs.map((p) => p.x)]);
  const ys = inOrder([...cards.flatMap((c) => [c.y - BELOW, c.y + c.height + BELOW]), ...outs.map((p) => p.y)]);
  const wide = xs.length;
  const free = (a: Point, b: Point): boolean =>
    cards.every((c) => Math.max(a.x, b.x) <= c.x - CLEAR || Math.min(a.x, b.x) >= c.x + c.width + CLEAR || Math.max(a.y, b.y) <= c.y - CLEAR || Math.min(a.y, b.y) >= c.y + c.height + CLEAR);
  const spot = (p: Point): number => ys.indexOf(p.y) * wide + xs.indexOf(p.x);
  const pointAt = (n: number): Point => ({ x: xs[n % wide] as number, y: ys[Math.floor(n / wide)] as number });
  const goals = new Map(ends.filter((p) => free(p.out, p.out)).map((p) => [spot(p.out), p]));
  const cost = new Map<number, number>();
  const back = new Map<number, number>();
  const buckets: number[][] = [];
  const push = (state: number, price: number, before?: number) => {
    if (price >= (cost.get(state) ?? Infinity)) return;
    cost.set(state, price);
    if (before === undefined) back.delete(state);
    else back.set(state, before);
    (buckets[Math.floor(price)] ??= []).push(state);
  };
  for (const p of starts) if (free(p.out, p.out)) push(spot(p.out) * 2, 0);
  for (let price = 0; price < buckets.length; price++) {
    for (const state of buckets[price] ?? []) {
      if (Math.floor(cost.get(state) as number) !== price) continue;
      const n = state >> 1;
      const upright = state & 1;
      const here = pointAt(n);
      const goal = goals.get(n);
      if (goal && !upright) {
        const way = [goal.at, goal.out];
        for (let at: number | undefined = state; at !== undefined; at = back.get(at)) way.push(pointAt(at >> 1));
        const start = starts.find((p) => p.out.x === way.at(-1)?.x && p.out.y === way.at(-1)?.y);
        return start && bare([...way.filter((p, i) => i === 0 || p.x !== way[i - 1]?.x || p.y !== way[i - 1]?.y), start.at].reverse());
      }
      push(n * 2 + (1 - upright), price + TURN, state);
      const x = n % wide;
      const nexts = upright ? [n - wide, n + wide] : [x > 0 ? n - 1 : -1, x < wide - 1 ? n + 1 : -1];
      for (const next of nexts) {
        if (next < 0 || next >= wide * ys.length) continue;
        const there = pointAt(next);
        if (free(here, there)) push(next * 2 + upright, price + Math.abs(there.x - here.x) + Math.abs(there.y - here.y), state);
      }
    }
  }
  return undefined;
}
