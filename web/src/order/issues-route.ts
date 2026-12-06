export const ROOTS_FORMS: readonly string[] = [];

export interface IssuesRoute {
  readonly node: string | undefined;
}

export function parseIssuesRoute(hash: string): IssuesRoute | undefined {
  const [path = ""] = hash.replace(/^#\/?/, "").split("?");
  const [head, node] = path.split("/").filter(Boolean);
  if (head !== "issues") return undefined;
  if (!node) return { node: undefined };
  try {
    return { node: decodeURIComponent(node) };
  } catch {
    return { node: undefined };
  }
}

export const issuesHash = (node?: string): string => (node ? "#/issues/" + encodeURIComponent(node) : "#/issues");

export function rootsFormsOf(search: string): string[] {
  const asked = new URLSearchParams(search).get("roots");
  const forms = asked ? asked.split(",").map((f) => f.trim()).filter((f) => f.startsWith("@")) : [];
  return forms.length > 0 ? forms : [...ROOTS_FORMS];
}

export const demoOn = (search: string): boolean => new URLSearchParams(search).has("demo");

export const demoPaused = (search: string): boolean => new URLSearchParams(search).get("demo") === "paused";
