import type { AriaRow } from "figaro-forms/aria";
import { labelOf } from "./roster";

export const FIND_METHOD = "figaro.list";
export const FIND_LIMIT = 20;
export const FIND_MAX_CHARS = 64;
export const FIND_DEBOUNCE_MS = 150;

export interface FindParams {
  readonly query: string;
  readonly limit: number;
  readonly before?: string;
}

export interface FindReply {
  readonly rows: readonly AriaRow[];
  readonly next?: string;
  readonly refused: number;
}

export interface FoundPage {
  readonly rows: readonly AriaRow[];
  readonly next?: string;
  readonly refused: number;
}

export function morePage(shown: FoundPage, page: FindReply): FoundPage {
  const seen = new Set(shown.rows.map((r) => r.id));
  const rows = [...shown.rows, ...page.rows.filter((r) => !seen.has(r.id))];
  return page.next !== undefined ? { rows, next: page.next, refused: page.refused } : { rows, refused: page.refused };
}

export function findQuery(text: string): string {
  const words = text.trim().split(/\s+/).filter((w) => w.replace(/^@/, "") !== "");
  return words.join(" ").slice(0, FIND_MAX_CHARS).trim();
}

export function findParams(query: string, before?: string): FindParams {
  return before ? { query, limit: FIND_LIMIT, before } : { query, limit: FIND_LIMIT };
}

export function readFindReply(raw: unknown): FindReply {
  const r = (raw ?? {}) as { figaros?: unknown; next_before?: unknown; refused?: unknown };
  const rows = Array.isArray(r.figaros) ? (r.figaros as unknown[]).filter((x): x is AriaRow => !!x && typeof x === "object" && typeof (x as AriaRow).id === "string") : [];
  const refused = typeof r.refused === "number" ? r.refused : 0;
  return typeof r.next_before === "string" && r.next_before !== "" ? { rows, next: r.next_before, refused } : { rows, refused };
}

const RANK: Record<FindField, number> = { id: 0, handle: 1, mantra: 2, role: 3 };

function fold(s: string | undefined): string {
  return (s ?? "").toLowerCase();
}

function bare(s: string): string {
  return s.startsWith("@") ? s.slice(1) : s;
}

export type FindField = "id" | "handle" | "mantra" | "role";

export function matchedBy(row: AriaRow, query: string): FindField | undefined {
  const terms = fold(query).split(" ").map(bare).filter(Boolean);
  if (!terms.length) return undefined;
  let best: FindField | undefined;
  for (const t of terms) {
    const by: FindField | undefined =
      bare(fold(row.id)).startsWith(t) || bare(fold(row.short)).startsWith(t)
        ? "id"
        : fold(row.handle).includes(t)
          ? "handle"
          : fold(row.mantra).includes(t)
            ? "mantra"
            : (row.roles ?? []).some((r) => fold(r).includes(t))
              ? "role"
              : undefined;
    if (by === undefined) return undefined;
    if (best === undefined || RANK[by] < RANK[best]) best = by;
  }
  return best;
}

export function rankFound(rows: readonly AriaRow[], query: string): AriaRow[] {
  const seen = new Set<string>();
  const kept: { row: AriaRow; rank: number; at: number }[] = [];
  rows.forEach((row, at) => {
    if (seen.has(row.id)) return;
    seen.add(row.id);
    const by = matchedBy(row, query);
    kept.push({ row, rank: by === undefined ? 4 : RANK[by], at });
  });
  return kept.sort((a, b) => a.rank - b.rank || a.at - b.at).map((k) => k.row);
}

export function foundLabel(row: AriaRow): string {
  return labelOf(row);
}

export function foundMeta(row: AriaRow): string {
  const short = row.short || row.id.slice(0, 8);
  const handle = row.handle && row.handle !== foundLabel(row) ? row.handle + " " : "";
  return handle + short + (row.state && row.state !== "idle" ? " · " + row.state : "");
}

export function findSummary(state: { query: string; rows: number; more: boolean; refused: number; error?: string; loading: boolean }): string {
  if (state.error) return "Search failed: " + state.error;
  if (state.loading) return "Searching";
  if (state.rows === 0) return state.refused ? "No figaro you may read matches “" + state.query + "”." : "No figaro matches “" + state.query + "”.";
  const n = state.rows + (state.more ? "+" : "");
  return n + (state.rows === 1 && !state.more ? " figaro" : " figaros");
}
