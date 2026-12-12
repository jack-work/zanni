export interface Family {
  readonly id: string;
  readonly partners: readonly string[];
  readonly children: readonly string[];
}

const pair = (ids: readonly string[]): string => ids.join("+");

export function familiesOf(
  edges: readonly (readonly [string, string])[],
  couples: readonly (readonly [string, string])[],
): Family[] {
  const parents = new Map<string, string[]>();
  for (const [from, to] of edges) parents.set(to, [...(parents.get(to) ?? []), from]);
  const byPartners = new Map<string, { partners: string[]; children: string[] }>();
  const family = (partners: string[]) => {
    const key = pair([...partners].sort());
    if (!byPartners.has(key)) byPartners.set(key, { partners, children: [] });
    return byPartners.get(key)!;
  };
  for (const [a, b] of couples) family([a, b]);
  for (const [child, of] of parents) {
    if (of.length <= 2) family(of).children.push(child);
    else for (const one of of) family([one]).children.push(child);
  }
  return [...byPartners.values()].map((f) => ({ id: pair(f.partners), ...f }));
}

export const asHubs = (families: readonly Family[]) =>
  families.map((f) => ({ id: f.id, sources: f.partners, targets: f.children }));

export interface Card {
  readonly width: number;
  readonly height: number;
}

export interface Look {
  readonly card: Card;
  readonly gap: number;
  readonly branchGap?: number;
  readonly spouse?: number;
}

export const TREE_LOOK: Look = {
  card: { width: 236, height: 164 },
  gap: 30,
  branchGap: 96,
  spouse: 0.86,
};

interface Seat {
  readonly id: string;
  readonly gen: number;
  readonly kind?: string;
}

export function unitsOf(
  nodes: readonly Seat[],
  edges: readonly (readonly [string, string])[],
  couples: readonly (readonly [string, string])[],
): string[][] {
  const parents = new Map<string, string[]>();
  for (const [from, to] of edges) parents.set(to, [...(parents.get(to) ?? []), from]);
  const partners = new Map<string, string[]>();
  for (const [a, b] of couples) {
    partners.set(a, [...(partners.get(a) ?? []), b]);
    partners.set(b, [...(partners.get(b) ?? []), a]);
  }
  const own = (id: string) => {
    const of = parents.get(id);
    return of ? pair([...of].sort()) : null;
  };
  const spouses = new Set(nodes.filter((p) => p.kind === "spouse").map((p) => p.id));
  const key = (id: string): string => {
    const blood = spouses.has(id)
      ? (partners.get(id) ?? []).find((q) => !spouses.has(q))
      : undefined;
    return own(id) ?? (blood ? key(blood) : id);
  };
  const units = new Map<string, string[]>();
  for (const p of nodes) {
    const k = key(p.id);
    units.set(k, [...(units.get(k) ?? []), p.id]);
  }
  return [...units.values()];
}

export function layoutInput(
  nodes: readonly Seat[],
  edges: readonly (readonly [string, string])[],
  couples: readonly (readonly [string, string])[],
  look: Look,
) {
  const { card, gap } = look, small = look.spouse ?? 1;
  const sized = (p: Seat) =>
    p.kind === "spouse"
      ? { width: Math.round(card.width * small), height: Math.round(card.height * small) }
      : card;
  const perGen = new Map<number, number>();
  for (const p of nodes) perGen.set(p.gen, (perGen.get(p.gen) ?? 0) + 1);
  const widest = Math.max(...perGen.values());
  return {
    graph: {
      nodes: nodes.map((p) => ({ id: p.id, ...sized(p) })),
      hubs: asHubs(familiesOf(edges, couples)),
    },
    units: unitsOf(nodes, edges, couples),
    options: {
      routing: "orthogonal",
      width: widest * (card.width + gap) + 48,
      maxColumns: Infinity,
      nodeGap: gap,
      branchGap: look.branchGap ?? gap,
      rowAlign: "middle",
    },
  };
}
