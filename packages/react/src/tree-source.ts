import type { PicturePlan } from "./tree-picture-layout";
import type { TreeNodeData } from "./tree-rows";

export type TreeTone = "idle" | "active" | "waiting" | "blocked" | "good" | "bad" | "off";

export interface TreeWord {
  readonly word: string;
  readonly tone: TreeTone;
}

export interface TreeLook {
  readonly color?: string;
  readonly layout?: "down" | "across";
  readonly x?: number;
  readonly y?: number;
}

export interface TreeFace {
  readonly kind: "seat" | "figaro" | "queue" | "issue" | "question" | "person" | "folder" | "file";
  readonly open?: number;
  readonly counted?: string;
  readonly wide?: boolean;
  readonly now?: number;
  readonly done?: number;
  readonly of?: number;
}

export interface TreeItem {
  readonly id: string;
  readonly parent?: string;
  readonly title: string;
  readonly state: TreeWord;
  readonly tags?: readonly TreeWord[];
  readonly who?: string;
  readonly after?: readonly string[];
  readonly more?: number;
  readonly fault?: string;
  readonly look?: TreeLook;
  readonly face?: TreeFace;
  readonly names?: readonly string[];
}

export type TreeStanding = "loading" | "live" | "stale" | "refused" | "gone";

export interface TreeSnapshot {
  readonly nodes: readonly TreeItem[];
  readonly plan?: PicturePlan;
  readonly standing: TreeStanding;
  readonly left: number;
}

export interface TreeFact {
  readonly name: string;
  readonly value?: string;
  readonly node?: string;
  readonly link?: string;
}

export interface TreeNote {
  readonly id?: string;
  readonly head?: string;
  readonly text: string;
  readonly nodes?: readonly string[];
}

export interface TreeSection {
  readonly title: string;
  readonly notes: readonly TreeNote[];
}

export interface TreeDetail {
  readonly text?: string;
  readonly facts: readonly TreeFact[];
  readonly sections: readonly TreeSection[];
}

export interface TreeAction {
  readonly name: string;
  readonly title: string;
  readonly go: string;
  readonly choices?: readonly string[];
  readonly limit?: number;
}

export interface TreeInput {
  readonly choice?: string;
  readonly text?: string;
}

export interface TreeOutcome {
  readonly ok: boolean;
  readonly unsure?: boolean;
  readonly said: string;
}

export interface TreeSource {
  snapshot(): TreeSnapshot;
  subscribe(changed: () => void): () => void;
  open(id: string): void;
  detail(id: string): TreeDetail | undefined;
  actions?(id: string): readonly TreeAction[];
  act?(id: string, action: string, input: TreeInput): Promise<TreeOutcome>;
}

export const TREE_NODES_MAX = 5000;

const RING = "in a ring";

function searchable(item: TreeItem): Record<string, string> {
  const row: Record<string, string> = { state: item.state.word };
  if (item.who) row.who = item.who;
  if (item.tags?.length) row.tags = item.tags.map((t) => t.word).join(" ");
  return row;
}

export function nestItems(items: readonly TreeItem[]): TreeNodeData[] {
  const byId = new Map<string, TreeItem>();
  for (const item of items.slice(0, TREE_NODES_MAX)) if (!byId.has(item.id)) byId.set(item.id, item);
  const built = new Map<string, TreeNodeData & { children: TreeNodeData[] }>();
  for (const item of byId.values()) built.set(item.id, { id: item.id, label: item.title, item, row: searchable(item), children: [] });
  const sound = new Set<string>();
  const ringed = new Set<string>();
  for (const start of byId.keys()) {
    const path = new Set<string>();
    let at: string | undefined = start;
    while (at !== undefined && byId.has(at) && !sound.has(at) && !path.has(at)) {
      path.add(at);
      at = byId.get(at)?.parent;
    }
    if (at !== undefined && path.has(at)) ringed.add(at);
    for (const id of path) sound.add(id);
  }
  const roots: TreeNodeData[] = [];
  for (const [id, node] of built) {
    const item = byId.get(id) as TreeItem;
    const up = item.parent === undefined || ringed.has(id) ? undefined : built.get(item.parent);
    if (ringed.has(id)) node.item = { ...item, fault: item.fault ?? RING };
    (up?.children ?? roots).push(node);
  }
  return roots;
}

export function levelsWithin(roots: readonly TreeNodeData[], rows: number): number {
  let level: readonly TreeNodeData[] = roots;
  let drawn = roots.length;
  for (let open = 0; ; open++) {
    level = level.flatMap((n) => n.children ?? []);
    if (level.length === 0) return Infinity;
    drawn += level.length;
    if (drawn > rows) return open;
  }
}

export function trailTo(items: ReadonlyMap<string, TreeItem>, id: string): string[] {
  const trail: string[] = [];
  const seen = new Set([id]);
  for (let up = items.get(id)?.parent; up !== undefined && items.has(up) && !seen.has(up); up = items.get(up)?.parent) {
    seen.add(up);
    trail.unshift(up);
  }
  return trail;
}
