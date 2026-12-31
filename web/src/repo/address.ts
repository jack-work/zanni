export interface RepoPlace {
  readonly id: string;
  readonly at: string;
  readonly node: string;
}

const NODE = /^(file|dir|top):/;
const FILES = "files:";
const DOTS = "...";

export function parseRepo(hash: string): RepoPlace | undefined {
  const parts = hash.replace(/^#\/?/, "").split("/");
  if (parts[0] !== "repo") return undefined;
  try {
    const [, id = "", ...rest] = parts.map(decodeURIComponent);
    const from = rest.findIndex((part) => NODE.test(part));
    const named = from < 0 ? rest : rest.slice(0, from);
    const node = from < 0 ? "" : rest.slice(from).join("/");
    return { id, at: named.join("/").replace(/^\/+|\/+$/g, ""), node };
  } catch {
    return { id: "", at: "", node: "" };
  }
}

const plain = (part: string): string =>
  encodeURIComponent(part).replace(/%2F/g, "/").replace(/%3A/g, ":");

export function repoHash(id = "", at = "", node = ""): string {
  const parts = ["repo", id, at, node];
  while (parts.at(-1) === "") parts.pop();
  return "#/" + parts.filter(Boolean).map(plain).join("/");
}

export const isSpan = (at: string): boolean => at.includes(DOTS);
export const spanOf = (base: string, head: string): string => base + DOTS + head;
export const headOf = (at: string): string => (isSpan(at) ? at.slice(at.indexOf(DOTS) + 3) : at);
export const baseOf = (at: string): string => (isSpan(at) ? at.slice(0, at.indexOf(DOTS)) : "");

export const meantBy = (said: string, branch: string): string => {
  if (said.startsWith(FILES)) return said.slice(FILES.length) || branch;
  return isSpan(said) || said === branch || said === "HEAD" ? said : spanOf(branch, said);
};

export const saidFor = (at: string, branch: string): string => {
  if (isSpan(at)) return baseOf(at) === branch ? headOf(at) : at;
  return at === branch || at === "HEAD" ? at : FILES + at;
};

export const shortName = (ref: string): string =>
  ref.replace(/^refs\/(heads\/|tags\/|scratch\/)?/, "");

const LANES = ["refs/scratch/lane/", "refs/scratch/", "refs/dev/"];

export const mayBeCalled = (name: string): readonly string[] =>
  name.startsWith("refs/") || name === "" ? [] : LANES.map((under) => under + name);
