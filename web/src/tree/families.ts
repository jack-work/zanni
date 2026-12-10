export interface Family {
  readonly id: string;
  readonly partners: readonly string[];
  readonly children: readonly string[];
}

const pair = (ids: readonly string[]): string => ids.join("+");

export function familiesOf(edges: readonly (readonly [string, string])[], couples: readonly (readonly [string, string])[]): Family[] {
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
