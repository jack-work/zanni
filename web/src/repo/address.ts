export interface RepoPlace {
  readonly id: string;
  readonly at: string;
  readonly node: string;
}

export function parseRepo(hash: string): RepoPlace | undefined {
  const parts = hash.replace(/^#\/?/, "").split("/");
  if (parts[0] !== "repo") return undefined;
  try {
    const [, id = "", at = "", node = ""] = parts.map(decodeURIComponent);
    return { id, at, node };
  } catch {
    return { id: "", at: "", node: "" };
  }
}

export function repoHash(id = "", at = "", node = ""): string {
  const parts = ["repo", id, at, node];
  while (parts.at(-1) === "") parts.pop();
  return "#/" + parts.map(encodeURIComponent).join("/");
}

const DOTS = "...";

export const isSpan = (at: string): boolean => at.includes(DOTS);
export const spanOf = (base: string, head: string): string => base + DOTS + head;
export const headOf = (at: string): string => (isSpan(at) ? at.slice(at.indexOf(DOTS) + 3) : at);
export const baseOf = (at: string): string => (isSpan(at) ? at.slice(0, at.indexOf(DOTS)) : "");
