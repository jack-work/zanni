import type { TreeRowData } from "zanni-react";

export interface Look {
  readonly width: number;
  readonly height: number;
  readonly indent: number;
  readonly gap: number;
  readonly aside: number;
  readonly sideBySide: boolean;
  readonly heightOf?: (id: string) => number;
}

export interface Card {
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

export interface Line {
  readonly from: string;
  readonly to: string;
  readonly points: readonly Point[];
}

export interface Laid {
  readonly nodes: readonly Card[];
  readonly edges: readonly Line[];
  readonly width: number;
  readonly height: number;
}

type Row = Pick<TreeRowData, "id" | "parent">;

const EDGE = 24;

export function layTree(rows: readonly Row[], look: Look): Laid {
  const kids = new Map<string | undefined, string[]>();
  for (const r of rows) kids.set(r.parent, [...(kids.get(r.parent) ?? []), r.id]);
  const under = (id: string | undefined): readonly string[] => kids.get(id) ?? [];
  const nodes: Card[] = [];
  const edges: Line[] = [];
  let width = 0;
  let height = 0;
  const tall = (id: string): number => look.heightOf?.(id) ?? look.height;
  const put = (id: string, x: number, y: number): Card => {
    const card = { id, x, y, width: look.width, height: tall(id) };
    nodes.push(card);
    width = Math.max(width, x + look.width);
    height = Math.max(height, y + card.height);
    return card;
  };
  const hang = (id: string, x: number, y: number): { right: number; bottom: number } => {
    const card = put(id, x, y);
    const rail = x + look.indent / 2;
    let right = x + look.width;
    let bottom = y + card.height;
    for (const kid of under(id)) {
      const top = bottom + look.gap;
      const level = top + tall(kid) / 2;
      const left = x + look.indent;
      edges.push({
        from: id,
        to: kid,
        points: [
          { x: rail, y: card.y + card.height },
          { x: rail, y: level },
          { x: left, y: level },
        ],
      });
      const block = hang(kid, left, top);
      right = Math.max(right, block.right);
      bottom = block.bottom;
    }
    return { right, bottom };
  };
  const inRow = (ids: readonly string[], y: number): number[] => {
    let x = EDGE;
    return ids.map((id) => {
      const at = x;
      x = hang(id, at, y).right + look.aside;
      return at + look.width / 2;
    });
  };

  const roots = under(undefined);
  const [only] = roots;
  if (!look.sideBySide) {
    let y = EDGE;
    for (const id of roots) y = hang(id, EDGE, y).bottom + look.gap;
  } else if (roots.length === 1 && only !== undefined && under(only).length > 0) {
    const drop = look.gap * 2;
    const centres = inRow(under(only), EDGE + tall(only) + drop);
    const middle = ((centres[0] ?? 0) + (centres.at(-1) ?? 0)) / 2;
    const top = put(only, middle - look.width / 2, EDGE);
    under(only).forEach((to, i) => {
      const x = centres[i] ?? 0;
      const bus = top.y + top.height + drop / 2;
      const points = [
        { x: middle, y: top.y + top.height },
        { x: middle, y: bus },
        { x, y: bus },
        { x, y: top.y + top.height + drop },
      ];
      edges.push({ from: only, to, points });
    });
  } else inRow(roots, EDGE);
  return { nodes, edges, width: width + EDGE, height: height + EDGE };
}
