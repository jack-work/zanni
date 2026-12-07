import type { IssueNode, Problem } from "./issue-tree";

export const PROBLEM_WORD: Record<Problem, string> = {
  refused: "closed to you",
  gone: "not found",
  unreadable: "cannot be read",
  failed: "read failed",
  loading: "loading",
  cycle: "cycle: already above",
  twice: "already shown",
  malformed: "no praxis keys",
  badform: "not a form id",
  elsewhere: "shown elsewhere",
  drifted: "parent_form names another form",
};

export function stackOf(node: IssueNode): string {
  if (node.k === undefined) return "";
  return node.n === undefined ? "[" + node.k + "]" : "[" + node.k + "-" + node.n + "]";
}

export function pathOf(node: IssueNode): string {
  return node.path.map((s) => "[" + s.k + "-" + s.n + "]").join("") + stackOf(node);
}

export function labelOf(node: IssueNode): string {
  if (node.depth === 0 && node.topic) return node.topic;
  return stackOf(node) || (node.number !== undefined ? "#" + node.number : "");
}

export const statusOf = (node: IssueNode): string => node.status || "unknown";
