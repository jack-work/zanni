export interface TopEdgeCheck {
  verdict: "candidate" | "none" | "inconclusive";
  container: Element | null;
  hit: Element | null;
  estimatedColor: string | null;
  walk: { element: Element; label: string; type: string; why: string }[];
  standalone: boolean;
}

export function checkTopEdge(options?: { window?: Window; ignore?: string }): TopEdgeCheck;
export function formatTopEdgeCheck(result: TopEdgeCheck): string;
