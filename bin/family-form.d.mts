import type { JsonObject } from "figaro-forms";

export interface TreeDoc {
  readonly version: number;
  readonly root?: string;
  readonly people: readonly Record<string, unknown>[];
  readonly unions: readonly Record<string, unknown>[];
  readonly sources: readonly Record<string, unknown>[];
  readonly collections?: readonly Record<string, unknown>[];
}

export function toForm(doc: unknown, copied?: { readonly at: string; readonly commit: string }): JsonObject;
export function toTree(
  form: unknown,
  options?: { readonly base?: unknown; readonly ref?: string; readonly at?: string },
): { readonly doc: TreeDoc; readonly changes: number; readonly dropped: number };
export function same(a: unknown, b: unknown): boolean;
