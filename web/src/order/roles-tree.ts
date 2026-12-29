import type { TreeNode, TreeState } from "figaro-forms/aria";
import type { TreeDetail, TreeFact, TreeItem, TreeWord } from "zanni-react";
import { bare, canonOf, formId } from "./charter";
import type { Drawn, ReadForm } from "./drawn";
import { away } from "./august";
import { rolesOf } from "./roles";

type Obj = Readonly<Record<string, unknown>>;

const obj = (v: unknown): Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {};
const str = (v: unknown): string => (typeof v === "string" ? v : "");

const TONE: Record<string, TreeWord["tone"]> = { active: "active", idle: "idle", dormant: "off" };

const VACANT: TreeWord = { word: "vacant", tone: "waiting" };

const stateOf = (node: TreeNode | undefined): TreeWord =>
  node ? { word: node.state, tone: TONE[node.state] ?? "idle" } : { word: "held", tone: "idle" };

function factsOf(node: TreeNode | undefined, now: number): TreeFact[] {
  const facts: TreeFact[] = [];
  const add = (name: string, value: string | undefined) => {
    if (value) facts.push({ name, value });
  };
  add("figaro", node?.handle);
  add("works on", node?.mantra);
  if (node?.ctx !== undefined && node.ctxLimit) {
    add("context", Math.round((100 * node.ctx) / node.ctxLimit) + " %");
  }
  if (node?.activeAt) add("last at work", away(node.activeAt - now));
  return facts;
}

export function rolesTree(
  tree: TreeState,
  read: ReadForm,
  also: ReadonlySet<string> = new Set(),
  unread: "shown" | "left out" = "shown",
): Drawn {
  const canon = canonOf(tree.nodes.keys());
  const nodes: TreeItem[] = [];
  const details = new Map<string, (now: number) => TreeDetail>();
  const held = rolesOf(tree)
    .filter((row) => row.holder || also.has(bare(row.id)))
    .map((row) => {
      const got = read(formId(row.id));
      const root = got.look === "ready" ? got.root : {};
      const { kind, ...chartered } = obj(root.chartered);
      const known = Object.keys(chartered).length > 0 && kind !== "queue-form";
      const silent = unread === "left out" && (got.look === "unreadable" || got.look === "refused");
      return { row, root, known, loading: got.look === "loading" || silent };
    });
  const topIds = new Set<string>();
  const named = new Set(also);
  for (const { root } of held.filter((h) => h.known)) {
    const chartered = obj(root.chartered);
    topIds.add(canon(str(chartered.root)));
    named.add(canon(str(chartered["reports-to"]))).add(canon(str(chartered.root)));
  }
  const seats = held.filter(
    (h) => h.known || (h.loading && (unread === "shown" || named.has(bare(h.row.id)))),
  );
  const seated = new Set(seats.map(({ row }) => bare(row.id)));
  const holders = new Set(seats.map(({ row }) => row.holder?.id));
  const lanes: TreeItem[] = [];
  const seen = new Set<string>();
  const lanesUnder = (above: TreeNode, parent: string): void => {
    for (const id of above.children) {
      const node = tree.nodes.get(id);
      if (!node || node.status !== "live" || holders.has(id) || seen.has(id)) continue;
      seen.add(id);
      const asleep = node.state === "dormant";
      if (!asleep) {
        const title = node.mantra || node.handle || node.label;
        const who = node.handle && { who: node.handle };
        const face = { kind: "figaro" } as const;
        lanes.push({ id, parent, title, state: stateOf(node), face, ...who });
        details.set(id, (now) => ({ facts: factsOf(node, now), sections: [] }));
      }
      lanesUnder(node, asleep ? parent : id);
    }
  };
  const top = seats.find(({ row }) => topIds.has(bare(row.id)));
  for (const { row, root, loading } of seats) {
    const chartered = obj(root.chartered);
    const id = formId(row.id);
    const above = [chartered["reports-to"], chartered.root].map((v) => canon(str(v)));
    if (loading && top) above.push(bare(top.row.id));
    const parent = above.find((a) => a !== bare(row.id) && seated.has(a));
    const holder = row.holder && tree.nodes.get(row.holder.id);
    const seat = str(chartered.seat);
    nodes.push({
      id,
      title: str(root["role-name"]) || row.name,
      state: row.holder ? stateOf(holder) : VACANT,
      face: { kind: "seat" },
      ...(parent && { parent: formId(parent) }),
      ...(row.holder && { who: row.holder.name }),
      ...(seat && { tags: [{ word: seat, tone: "idle" }] }),
    });
    details.set(id, (now) => ({ facts: factsOf(holder, now), sections: [] }));
    if (holder) lanesUnder(holder, id);
  }
  return { nodes: [...lanes, ...nodes], details, left: 0, nextAt: Infinity };
}
