import type { ReactNode } from "react";
import type { TreeItem } from "./tree-source";

export interface TreeNodeData {
  id: string;
  label: string;
  value?: string;
  count?: number | null;
  peek?: string;
  inline?: string;
  role?: string;
  mantra?: string;
  here?: boolean;
  hint?: string;
  key?: string;
  row?: Readonly<Record<string, unknown>>;
  childKey?: string;
  item?: TreeItem;
  children?: readonly TreeNodeData[];
}

export interface RowShown {
  label?: ReactNode;
  mantra?: ReactNode;
  value?: ReactNode;
}

export interface TreeRowData {
  id: string;
  parent: string | undefined;
  depth: number;
  label: string;
  leaf: boolean;
  gap: string;
  value: string;
  inline: string;
  count: number | null;
  peek: string;
  role: string;
  mantra: string;
  here: boolean;
  hint: string;
  expandable: boolean;
  open: boolean;
  item?: TreeItem;
  shown?: RowShown;
}

export const LABEL_PAD_MAX = 24;
export const INLINE_MAX = 3;
export const INLINE_COLUMNS = 60;
export const PEEK_KEYS = 4;
export const VALUE_COLUMNS = 120;
export const SNIPPET_SEP = "\u001f";

const width = (s: string): number => [...s].length;

export function branchPeek(kids: readonly TreeNodeData[]): string {
  if (kids.length === 0) return "";
  const names = kids.slice(0, PEEK_KEYS).map((k) => k.label).join(" · ");
  return kids.length > PEEK_KEYS ? names + " …" : names;
}

export function inlineBranch(kids: readonly TreeNodeData[]): string {
  if (kids.length === 0 || kids.length > INLINE_MAX) return "";
  if (kids.some((k) => k.value === undefined || /^\s*[{[]/.test(k.value))) return "";
  const text = "{" + kids.map((k) => k.label + ": " + k.value).join(", ") + "}";
  return width(text) > INLINE_COLUMNS ? "" : text;
}

export function treeRows(roots: readonly TreeNodeData[], isOpen: (id: string, depth: number) => boolean = () => false): TreeRowData[] {
  const rows: TreeRowData[] = [];
  const walk = (kids: readonly TreeNodeData[], depth: number, parent: string | undefined) => {
    let pad = 0;
    for (const k of kids) if (k.value !== undefined) pad = Math.max(pad, Math.min(width(k.label), LABEL_PAD_MAX));
    for (const n of kids) {
      const sub = n.children ?? [];
      const leaf = n.value !== undefined && sub.length === 0;
      const expandable = sub.length > 0 || (n.item?.more ?? 0) > 0;
      const open = !leaf && expandable && isOpen(n.id, depth);
      const own = leaf && width(n.label) > LABEL_PAD_MAX ? 0 : pad;
      rows.push({
        id: n.id,
        parent,
        depth,
        label: n.label,
        leaf,
        gap: leaf ? " ".repeat(Math.max(own - width(n.label), 0)) : "",
        value: n.value ?? "",
        inline: leaf || open ? "" : (n.inline ?? (n.peek === undefined ? inlineBranch(sub) : "")),
        count: n.count === undefined ? sub.length || (n.item?.more ?? 0) : n.count,
        peek: n.peek ?? (open ? "" : branchPeek(sub)),
        role: n.role ?? "",
        mantra: n.mantra ?? "",
        here: n.here === true,
        hint: n.hint ?? "",
        expandable,
        open,
        ...(n.item && { item: n.item }),
      });
      if (open) walk(sub, depth + 1, n.id);
    }
  };
  walk(roots, 0, undefined);
  return rows;
}
