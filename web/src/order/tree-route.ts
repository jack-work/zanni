export interface TreeRoute {
  readonly source: string;
  readonly root: string | undefined;
  readonly node: string | undefined;
  readonly picture?: boolean;
}

const EVERY_QUEUE: TreeRoute = { source: "queue", root: undefined, node: undefined };

export function parseTreeRoute(hash: string): TreeRoute | undefined {
  const [path = "", asked = ""] = hash.replace(/^#\/?/, "").split("?");
  const [head, ...rest] = path.split("/").filter(Boolean);
  if (head === undefined || head === "issues") return EVERY_QUEUE;
  if (head !== "tree") return undefined;
  try {
    const [source = "", root, node] = rest.map(decodeURIComponent);
    const picture = new URLSearchParams(asked).get("as") === "picture";
    return { source, root, node, ...(picture && { picture }) };
  } catch {
    return { source: "", root: undefined, node: undefined };
  }
}

export const treeHash = (source: string, root?: string, node?: string, picture = false): string =>
  "#/tree/" +
  [source, root, root && node]
    .filter((part): part is string => !!part)
    .map(encodeURIComponent)
    .join("/") +
  (picture ? "?as=picture" : "");
