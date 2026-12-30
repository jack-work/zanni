import type { TreeItem, TreeWord } from "zanni-react";
import type { Change, Span, Tree } from "./calls";

export const ROOT = "repo";
export const fileId = (path: string): string => "file:" + path;
export const dirId = (path: string): string => "dir:" + path;
export const pathOf = (id: string): string => (id.startsWith("file:") ? id.slice(5) : "");

interface Leaf {
  readonly path: string;
  readonly state: TreeWord;
  readonly who?: string;
}

const TOP = "";
const upOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

function nest(top: TreeItem, leaves: readonly Leaf[], counted: string): TreeItem[] {
  const files = new Map<string, Leaf[]>();
  const dirs = new Map<string, Set<string>>();
  const total = new Map<string, number>();
  for (const leaf of leaves) {
    const home = upOf(leaf.path);
    files.set(home, [...(files.get(home) ?? []), leaf]);
    for (let dir = home; ; dir = upOf(dir)) {
      total.set(dir, (total.get(dir) ?? 0) + 1);
      if (dir === TOP) break;
      dirs.set(upOf(dir), (dirs.get(upOf(dir)) ?? new Set()).add(dir));
    }
  }
  const nodes: TreeItem[] = [top];
  const byName = (a: string, b: string): number => a.localeCompare(b);
  const put = (dir: string, parent: string, title: string): void => {
    const own = dir === TOP ? (files.get(TOP)?.length ?? 0) : (total.get(dir) ?? 0);
    nodes.push({
      id: dirId(dir),
      parent,
      title,
      state: { word: "", tone: "idle" },
      who: String(own),
      face: { kind: "folder", open: own, counted },
    });
    if (dir !== TOP) inside(dir, dirId(dir));
    for (const leaf of [...(files.get(dir) ?? [])].sort((a, b) => byName(a.path, b.path))) {
      nodes.push({
        id: fileId(leaf.path),
        parent: dirId(dir),
        title: nameOf(leaf.path),
        state: leaf.state,
        names: [leaf.path],
        ...(leaf.who && { who: leaf.who }),
        face: { kind: "file" },
      });
    }
  };
  const inside = (dir: string, parent: string): void => {
    for (const first of [...(dirs.get(dir) ?? [])].sort(byName)) {
      let deep = first;
      for (;;) {
        const only = [...(dirs.get(deep) ?? [])];
        if (only.length !== 1 || files.has(deep)) break;
        deep = only[0] as string;
      }
      put(deep, parent, (dir === TOP ? deep : deep.slice(dir.length + 1)) + "/");
    }
  };
  inside(TOP, ROOT);
  if (files.has(TOP)) put(TOP, ROOT, "at the top");
  return nodes;
}

const sizeOf = (bytes: number): string =>
  bytes < 1000
    ? bytes + " B"
    : bytes < 1e6
      ? Math.round(bytes / 1000) + " kB"
      : (bytes / 1e6).toFixed(1) + " MB";

export function filesTree(title: string, at: string, tree: Tree): TreeItem[] {
  const state: TreeWord = { word: at, tone: "active" };
  const top: TreeItem = { id: ROOT, title, state, face: { kind: "seat", wide: true } };
  const leaves = tree.entries.map((e): Leaf => {
    const word = e.mode === "link" ? "a link" : e.mode === "module" ? "another repository" : "file";
    return { path: e.path, state: { word, tone: "idle" }, who: e.mode ? word : sizeOf(e.size) };
  });
  return nest(top, leaves, "files");
}

const SAID: Record<string, TreeWord> = {
  A: { word: "new", tone: "good" },
  C: { word: "copied", tone: "good" },
  D: { word: "removed", tone: "bad" },
  R: { word: "renamed", tone: "waiting" },
  T: { word: "of another kind", tone: "waiting" },
};
const CHANGED: TreeWord = { word: "changed", tone: "active" };

export const saidOf = (c: Change): TreeWord => SAID[c.status.slice(0, 1)] ?? CHANGED;

export const countsOf = (add: number | null, del: number | null): string =>
  [add ? "+" + add : "", del ? "−" + del : ""].filter(Boolean).join(" ");

export function changesTree(title: string, base: string, span: Span): TreeItem[] {
  const sum = (of: (c: Change) => number | null): number =>
    span.files.reduce((n, c) => n + (of(c) ?? 0), 0);
  const counts = countsOf(
    sum((c) => c.additions),
    sum((c) => c.deletions),
  );
  const word = "against " + base;
  const top: TreeItem = {
    id: ROOT,
    title,
    state: { word, tone: "active" },
    who: counts,
    face: { kind: "seat", wide: true },
  };
  const leaves = span.files.map((c): Leaf => {
    const who = c.binary ? "binary" : countsOf(c.additions, c.deletions);
    return { path: c.path, state: saidOf(c), who: who || saidOf(c).word };
  });
  return nest(top, leaves, "changed");
}
