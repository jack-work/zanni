import { VALUE_COLUMNS, clip, inlineBranch, shortId, stamp, type TreeNodeData } from "../../index";
import type { TreeNode, TreeState } from "figaro-forms/aria";

const EPOCH_MS_LOW = 1_000_000_000_000;
const EPOCH_MS_HIGH = 100_000_000_000_000;

function epochText(label: string, raw: unknown): string | undefined {
  if (label !== "at" && !label.endsWith("_at")) return undefined;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < EPOCH_MS_LOW || raw >= EPOCH_MS_HIGH) return undefined;
  return stamp(raw);
}

export function leafPreview(label: string, v: unknown): string {
  const at = epochText(label, v);
  if (at) return at;
  const raw = JSON.stringify(v) ?? "null";
  return clip(raw.replace(/\s+/g, " ").trim(), VALUE_COLUMNS);
}

export const REFUSED = "not available to you";

const FORKS = "forks";

export interface TopologyForms {
  readonly troupe: unknown;
  readonly arias: Readonly<Record<string, unknown>>;
}

function keyCount(v: unknown): number {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? Object.keys(v).length : 0;
}

type Row = Record<string, unknown>;

export function ariaRows(root: unknown): Map<string, Row> {
  const out = new Map<string, Row>();
  const walk = (level: unknown) => {
    if (level === null || typeof level !== "object") return;
    for (const row of Object.values(level as Record<string, unknown>)) {
      if (row === null || typeof row !== "object") continue;
      const id = (row as Row).id;
      if (typeof id === "string") out.set(id, row as Row);
      walk((row as Row).forks);
    }
  };
  walk((root as { arias?: unknown } | undefined)?.arias);
  return out;
}

export function topologyNodes(tree: TreeState, here: string | undefined, forms: TopologyForms): TreeNodeData[] {
  const rows = new Map<string, Row>();
  for (const root of Object.values(forms.arias)) for (const [id, row] of ariaRows(root)) rows.set(id, row);
  const recency = (n: TreeNode): number => {
    const row = rows.get(n.id);
    const at = row?.recency ?? row?.active_at;
    return typeof at === "number" ? at : (n.activeAt ?? 0);
  };
  const figaros = (ids: readonly string[]): TreeNode[] =>
    ids.flatMap((id) => {
      const n = tree.nodes.get(id);
      if (!n) return [];
      return n.kind === "role" ? figaros(n.children) : [n];
    });
  const ordered = (ids: readonly string[]): TreeNode[] => figaros(ids).sort((a, b) => recency(b) - recency(a) || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
  const make = (n: TreeNode): TreeNodeData => {
    const kids = ordered(n.children).map(make);
    return {
      id: n.id,
      label: n.handle ?? n.label,
      count: kids.length || null,
      peek: "",
      role: n.roles.join(" "),
      mantra: n.mantra ?? "",
      here: n.id === here,
      hint: "Enter attend · x kill",
      row: rows.get(n.id),
      childKey: FORKS,
      children: kids,
    };
  };
  const out: TreeNodeData[] = [];
  for (const d of tree.daemons) {
    const arias = ordered(tree.roots.filter((id) => tree.nodes.get(id)?.daemon === d.id)).map(make);
    if (arias.length === 0) {
      if (d.error) out.push({ id: "@node:" + d.id, label: d.id, count: 0, peek: "", mantra: REFUSED, here: d.self, children: [] });
      continue;
    }
    const group: TreeNodeData = { id: "@arias:" + d.id, label: "arias", count: arias.length, peek: "", children: arias };
    const mine = (forms.troupe as Record<string, unknown> | undefined)?.[d.id];
    out.push({ id: "@node:" + d.id, label: d.id, count: keyCount(mine) || 1, peek: "", inline: inlineBranch(formNodes(mine)), here: d.self, children: [group] });
  }
  return out;
}

export function forksUnder(tree: TreeState, id: string): number {
  let n = 0;
  const seen = new Set<string>([id]);
  const walk = (at: string) => {
    for (const c of tree.nodes.get(at)?.children ?? []) {
      if (seen.has(c)) continue;
      seen.add(c);
      if (tree.nodes.get(c)?.kind !== "role") n++;
      walk(c);
    }
  };
  walk(id);
  return n;
}

export function killLine(tree: TreeState, id: string): string {
  const node = tree.nodes.get(id);
  const name = node?.handle ?? node?.label ?? shortId(id);
  const forks = forksUnder(tree, id);
  return forks === 0 ? name : name + " and its " + (forks === 1 ? "fork" : forks + " forks");
}

export function ancestorsOf(tree: TreeState, id: string | undefined): Set<string> {
  const out = new Set<string>();
  let cur = id ? tree.nodes.get(id) : undefined;
  const seen = new Set<string>();
  while (cur && cur.parent && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.add(cur.parent);
    cur = tree.nodes.get(cur.parent);
  }
  return out;
}

export function topologyOpen(tree: TreeState | undefined, here: string | undefined): (id: string) => boolean {
  const chain = tree ? ancestorsOf(tree, here) : new Set<string>();
  if (here) chain.add(here);
  return (id) => id.startsWith("@") || chain.has(id);
}

export function formNodes(root: unknown, prefix = ""): TreeNodeData[] {
  if (root === null || typeof root !== "object" || Array.isArray(root)) return [];
  return Object.keys(root)
    .sort()
    .map((k) => {
      const v = (root as Record<string, unknown>)[k];
      const path = prefix ? prefix + "." + k : k;
      const branch = v !== null && typeof v === "object" && !Array.isArray(v);
      if (!branch) return { id: path, label: k, value: leafPreview(k, v) };
      const children = formNodes(v, path);
      return { id: path, label: k, count: children.length, children };
    });
}
