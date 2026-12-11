export interface Site {
  body: string;
  title: string;
  map: {
    founder: string;
    nodes: {
      id: string;
      gen: number;
      kind: string;
      title: string;
      mark: string;
      line: string;
      summary: string;
      footer: string;
    }[];
    edges: [string, string][];
    couples: [string, string][];
  };
  collections: { title: string; kind: string; members: string[] }[];
  ids: Map<string, string>;
}

export function renderSite(
  doc: unknown,
  options: { asOf: number; livingDetail?: boolean; title?: string | null },
): Site;
