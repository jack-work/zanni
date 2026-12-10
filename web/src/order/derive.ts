import type { BoundFormState, TreeState } from "figaro-forms/aria";
import type { Freshness } from "figaro-forms";
import {
  bare,
  canonOf,
  charterRoleOf,
  formId,
  pickCentral,
  queueFormOf,
  sameId,
  type Canon,
  type CharterRole,
  type QueueForm,
} from "./charter";
import { enumerateForms } from "./enumerate";
import { shortId } from "zanni-react";
import { rolesOf, type RoleRow } from "./roles";

export type FormRead = Pick<BoundFormState, "root" | "ready" | "refusal" | "phase" | "freshness"> &
  Partial<Pick<BoundFormState, "error">>;

export interface Read {
  readonly id: string;
  readonly form: FormRead;
  readonly role: CharterRole | undefined;
  readonly queue: QueueForm | undefined;
  readonly listed: boolean;
}

export type OrderView =
  | { readonly kind: "loading"; readonly central: undefined }
  | { readonly kind: "none"; readonly central: undefined }
  | { readonly kind: "ready"; readonly central: string; readonly queues: readonly QueueForm[] };

export const settled = (form: FormRead): boolean =>
  form.refusal !== undefined || form.phase !== "loading";

export const completeOf = (view: OrderView, reads: readonly Read[]): boolean =>
  view.kind !== "loading" && reads.every((r) => settled(r.form));

export type Standing = "current" | "resyncing" | "stale";

export function standingOf(o: {
  live: boolean;
  complete: boolean;
  tree: Freshness;
  forms: readonly FormRead[];
}): Standing {
  const seen = [o.tree, ...o.forms.filter((f) => f.phase === "ready").map((f) => f.freshness)];
  if (!o.live || seen.includes("stale")) return "stale";
  return !o.complete || seen.includes("resyncing") ? "resyncing" : "current";
}

export const canonFor = (tree: TreeState | null): Canon =>
  canonOf(tree ? [...tree.nodes.keys()] : []);

export function readsOf(o: {
  tree: TreeState;
  canon: Canon;
  asked: string | undefined;
  formOf: (id: string) => FormRead;
}): Read[] {
  const { tree, canon, asked, formOf } = o;
  const rows = new Map<string, RoleRow>(rolesOf(tree).map((r) => [bare(canon(r.id)), r]));
  const ids = new Map(enumerateForms(tree).map((id) => [bare(canon(id)), formId(canon(id))]));
  if (asked) ids.set(bare(canon(asked)), formId(canon(asked)));
  const read = (id: string): Read => {
    const form = formOf(id);
    const row = rows.get(bare(id));
    const name = row?.name ?? shortId(id);
    return {
      id,
      form,
      role: charterRoleOf(id, name, row?.holder?.id ?? "", form.root, canon),
      queue: queueFormOf(id, name, form.root, canon),
      listed: row !== undefined,
    };
  };
  const first = [...ids.values()].map(read);
  const extra = new Map<string, string>();
  for (const r of first) {
    const root = r.role?.chartered.root ?? r.queue?.root;
    if (root && !ids.has(bare(root))) extra.set(bare(root), root);
  }
  return [...first, ...[...extra.values()].map(read)];
}

export function viewOf(o: {
  tree: TreeState;
  canon: Canon;
  reads: readonly Read[];
  asked: string | undefined;
}): OrderView {
  const { tree, canon, reads, asked } = o;
  if (!tree.ready && tree.nodes.size === 0) return { kind: "loading", central: undefined };
  const roles = reads.flatMap((r) => (r.role ? [r.role] : []));
  const queues = reads.flatMap((r) => (r.queue ? [r.queue] : []));
  const askedId = asked ? formId(canon(asked)) : undefined;
  const waiting = reads.some((r) => !settled(r.form));
  const chosen = askedId ? roles.find((r) => r.id === askedId) : pickCentral(roles);
  if (!chosen) {
    return waiting ? { kind: "loading", central: undefined } : { kind: "none", central: undefined };
  }
  if (!chosen.chartered.central) return { kind: "none", central: undefined };
  const central = chosen.id;
  return { kind: "ready", central, queues: queues.filter((q) => sameId(q.root, central)) };
}
