export interface Row {
  readonly kind: "same" | "add" | "del" | "gap";
  readonly before?: number;
  readonly after?: number;
  readonly text: string;
}

const AROUND = 3;
const EDITS_MOST = 1500;

export function linesOf(text: string): string[] {
  if (text === "") return [];
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

function commonLines(a: readonly string[], b: readonly string[]): [number, number][] {
  const [n, m] = [a.length, b.length];
  const most = Math.min(n + m, EDITS_MOST);
  const reach = new Map<number, number>([[1, 0]]);
  const trace: Map<number, number>[] = [];
  const from = (k: number, d: number, at: ReadonlyMap<number, number>): number =>
    k === -d || (k !== d && (at.get(k - 1) ?? -1) < (at.get(k + 1) ?? -1)) ? k + 1 : k - 1;
  for (let d = 0; d <= most; d++) {
    trace.push(new Map(reach));
    for (let k = -d; k <= d; k += 2) {
      const up = from(k, d, reach);
      let x = (reach.get(up) ?? 0) + (up < k ? 1 : 0);
      while (x < n && x - k < m && a[x] === b[x - k]) x++;
      reach.set(k, x);
      if (x >= n && x - k >= m) return walkBack(trace, from, n, m);
    }
  }
  return [];
}

function walkBack(
  trace: readonly ReadonlyMap<number, number>[],
  from: (k: number, d: number, at: ReadonlyMap<number, number>) => number,
  n: number,
  m: number,
): [number, number][] {
  const pairs: [number, number][] = [];
  let [x, y] = [n, m];
  for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
    const at = trace[d] as ReadonlyMap<number, number>;
    const up = from(x - y, d, at);
    const wasX = d === 0 ? 0 : (at.get(up) ?? 0);
    const wasY = d === 0 ? 0 : wasX - up;
    while (x > wasX && y > wasY) pairs.push([--x, --y]);
    [x, y] = [wasX, wasY];
  }
  return pairs.reverse();
}

export function diffRows(before: string, after: string): Row[] {
  const [a, b] = [linesOf(before), linesOf(after)];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  const room = Math.min(a.length, b.length) - head;
  while (tail < room && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const inside = commonLines(a.slice(head, a.length - tail), b.slice(head, b.length - tail));
  const pairs: [number, number][] = [
    ...Array.from({ length: head }, (_, i): [number, number] => [i, i]),
    ...inside.map(([x, y]): [number, number] => [x + head, y + head]),
    ...Array.from({ length: tail }, (_, i): [number, number] => [
      a.length - tail + i,
      b.length - tail + i,
    ]),
  ];
  const rows: Row[] = [];
  let [x, y] = [0, 0];
  for (const [nextX, nextY] of [...pairs, [a.length, b.length] as const]) {
    while (x < nextX) rows.push({ kind: "del", before: x + 1, text: a[x++] as string });
    while (y < nextY) rows.push({ kind: "add", after: y + 1, text: b[y++] as string });
    if (x < a.length && y < b.length)
      rows.push({ kind: "same", before: ++x, after: ++y, text: a[x - 1] as string });
  }
  return rows;
}

export function onlyNear(rows: readonly Row[]): Row[] {
  const near = new Uint8Array(rows.length);
  rows.forEach((r, i) => {
    if (r.kind === "same") return;
    near.fill(1, Math.max(0, i - AROUND), Math.min(rows.length, i + AROUND + 1));
  });
  const out: Row[] = [];
  let hidden = 0;
  const shut = () => {
    const words = hidden === 1 ? "1 line" : hidden + " lines";
    if (hidden > 0) out.push({ kind: "gap", text: words + " the same" });
    hidden = 0;
  };
  rows.forEach((r, i) => {
    if (!near[i]) return void hidden++;
    shut();
    out.push(r);
  });
  shut();
  return out;
}
