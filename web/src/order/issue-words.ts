import type { IssueNode, Problem } from "./issue-tree";
import { READ_WORD } from "./read-words";

export const PROBLEM_WORD: Record<Problem, string> = {
  refused: READ_WORD.refused,
  gone: READ_WORD.gone,
  unreadable: READ_WORD.incompatible,
  failed: READ_WORD.failed,
  loading: "loading",
  cycle: "cycle: already above",
  twice: "already shown",
  malformed: "no praxis keys",
  badform: "not a form id",
  elsewhere: "shown elsewhere",
  drifted: "parent_form names another form",
};

function stackOf(node: IssueNode): string {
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
