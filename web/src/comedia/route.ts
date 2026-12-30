export interface Place {
  readonly store: string;
  readonly root: string;
  readonly node: string | undefined;
  readonly view?: View;
  readonly pane?: boolean;
}

export type View = "tree" | "focus";

export const STORE = "local";
export const EVERYTHING = "all";

export const inFrame = (hash: string, base = ""): string =>
  base && hash.startsWith(base) ? "#" + hash.slice(base.length) : hash;

export function parsePlace(hash: string): Place | undefined {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts.length === 0) return { store: STORE, root: EVERYTHING, node: undefined };
  if (parts[0] !== STORE) return undefined;
  try {
    const [store = STORE, root = EVERYTHING, node, view, pane] = parts.map(decodeURIComponent);
    if (view !== "tree" && view !== "focus") return { store, root, node };
    return { store, root, node, view, pane: pane === "open" };
  } catch {
    return { store: STORE, root: EVERYTHING, node: undefined };
  }
}

export function placeHash(
  root: string,
  node?: string,
  view?: View,
  pane = false,
  base = "",
): string {
  const seen = node && view ? [view, ...(pane ? ["open"] : [])] : [];
  const parts = [STORE, root, ...(node ? [node] : []), ...seen];
  return (base || "#") + "/" + parts.map(encodeURIComponent).join("/");
}

const KEPT = "comedia.view";

export function keptView(): View {
  try {
    return localStorage.getItem(KEPT) === "focus" ? "focus" : "tree";
  } catch {
    return "tree";
  }
}

export function keepView(view: View): void {
  try {
    localStorage.setItem(KEPT, view);
  } catch {
    return;
  }
}
