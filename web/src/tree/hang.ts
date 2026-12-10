export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Box {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Edge {
  readonly from: string;
  readonly to: string;
  readonly points: readonly Point[];
}

const pair = (a: string, b: string): string => [a, b].sort().join("+");

export function hangFromCouples(nodes: readonly Box[], edges: readonly Edge[], couples: readonly (readonly [string, string])[]): Edge[] {
  const box = new Map(nodes.map((n) => [n.id, n]));
  const midpoint = new Map<string, Point>();
  for (const [a, b] of couples) {
    const one = box.get(a), two = box.get(b);
    if (!one || !two || one.y !== two.y) continue;
    const [left, right] = one.x < two.x ? [one, two] : [two, one];
    if (nodes.some((n) => n.y === left.y && n.x > left.x && n.x < right.x)) continue;
    midpoint.set(pair(a, b), { x: Math.round((left.x + left.width + right.x) / 2), y: left.y + left.height / 2 });
  }
  const parents = new Map<string, string[]>();
  for (const e of edges) parents.set(e.to, [...(parents.get(e.to) ?? []), e.from]);
  const out: Edge[] = [];
  const hung = new Set<string>();
  for (const e of edges) {
    const both = parents.get(e.to)!;
    const key = both.length === 2 ? pair(both[0]!, both[1]!) : "";
    const point = midpoint.get(key);
    if (!point) {
      out.push(e);
      continue;
    }
    if (hung.has(e.to)) continue;
    hung.add(e.to);
    const [, exit, ...rest] = e.points;
    out.push({ ...e, from: key, points: [point, { x: point.x, y: exit!.y }, ...rest] });
  }
  return out;
}
