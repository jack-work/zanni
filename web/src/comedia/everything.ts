import type { TreeState } from "figaro-forms/aria";
import type { TreeDetail, TreeItem } from "zanni-react";
import { INDEX_NAME, queueId, queueTree } from "../order/august";
import { bare, formId } from "../order/charter";
import { FAULT, type Drawn, type ReadForm } from "../order/drawn";
import { rolesOf } from "../order/roles";
import { rolesTree } from "../order/roles-tree";
import { lookIn } from "./look";

const ownerOf = (read: ReadForm, index: string): string => {
  const got = read(index);
  const inside = got.look === "ready" ? got.root.august_index : undefined;
  const owner = (inside as { owner?: { form?: unknown } } | undefined)?.owner?.form;
  return typeof owner === "string" ? owner : "";
};

export function everythingTree(
  tree: TreeState,
  read: ReadForm,
  now: number,
  opened: ReadonlySet<string>,
  stood: readonly string[] = [],
): Drawn {
  const listed = rolesOf(tree);
  const indexes = listed.filter((r) => r.name.startsWith(INDEX_NAME));
  const forms = indexes.map((r) => formId(r.id));
  const owners = new Map(forms.map((form) => [form, ownerOf(read, form)]));
  const byName = new Map(listed.map((r) => [r.name, formId(r.id)]));
  const seatOf = new Map(
    indexes.map((r) => {
      const form = formId(r.id);
      return [form, owners.get(form) || byName.get(r.name.slice(INDEX_NAME.length)) || ""];
    }),
  );
  const owning = new Set([...seatOf.values()].map(bare));
  const seats = rolesTree(tree, read, owning, "left out");
  const seated = new Set(seats.nodes.map((n) => n.id));
  const work = queueTree({ forms, as: "owners" }, read, now, opened);
  const details = new Map<string, (now: number) => TreeDetail>([...seats.details, ...work.details]);
  const formIn = (n: TreeItem) => forms.find((f) => n.id === f || n.id === queueId(f));
  const homeless = (n: TreeItem): boolean => {
    const form = n.fault === FAULT.loading ? formIn(n) : undefined;
    return form !== undefined && !seated.has(seatOf.get(form) ?? "");
  };
  const placed = work.nodes.filter((n) => !homeless(n));
  const queues = placed.map((n): TreeItem => {
    const form = formIn(n);
    if (form === undefined) return n;
    const seat = seatOf.get(form) ?? "";
    const name = tree.nodes.get(seat)?.roleName ?? n.title;
    details.set(n.id, () => ({ facts: [{ name: "owner", value: name }], sections: [] }));
    const waiting = n.fault && { state: { word: n.fault, tone: "idle" as const } };
    const { fault: _fault, ...rest } = n;
    return { ...rest, ...waiting, title: "Queue", ...(seated.has(seat) && { parent: seat }) };
  });
  const dressed = seats.nodes.map((n): TreeItem => {
    const got = n.id.startsWith("@") ? read(n.id) : undefined;
    const look = got?.look === "ready" ? lookIn(got.root) : undefined;
    return look ? { ...n, look } : n;
  });
  const place = new Map(stood.map((id, i) => [id, i]));
  const rank = (n: TreeItem): number => place.get(n.id) ?? Infinity;
  const nodes = [...queues, ...dressed].map((n, i) => ({ n, i }));
  nodes.sort((a, b) => {
    const [first, second] = [rank(a.n), rank(b.n)];
    return first === second ? a.i - b.i : first - second;
  });
  return { ...work, nodes: nodes.map(({ n }) => n), details };
}
