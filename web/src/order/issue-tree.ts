import { isObject, type Json, type JsonObject } from "figaro-forms";
import type { BoundFormState } from "figaro-forms/aria";
import { text } from "zanni-react/jotai/lib/json";
import { failureOf } from "./read-words";

const STATUSES = [
  "posted",
  "claimed",
  "split",
  "in-progress",
  "review",
  "blocked",
  "handoff",
  "pr-open",
  "done",
  "resolved",
  "cancelled",
] as const;

export type Look = "ready" | "loading" | "refused" | "gone" | "unreadable" | "failed";

export interface FormLook {
  readonly look: Look;
  readonly root: JsonObject;
}

export const lookOf = (
  form: Pick<BoundFormState, "ready" | "phase" | "refusal" | "root" | "error">,
): FormLook => {
  if (form.refusal !== undefined) return { look: "refused", root: {} };
  if (form.phase === "gone") return { look: "gone", root: {} };
  if (form.phase === "failed") return { look: failureOf(form.error ?? ""), root: {} };
  if (form.phase === "incompatible") return { look: "unreadable", root: {} };
  return form.ready ? { look: "ready", root: form.root } : { look: "loading", root: {} };
};

export type Problem =
  | "refused"
  | "gone"
  | "unreadable"
  | "failed"
  | "loading"
  | "cycle"
  | "twice"
  | "malformed"
  | "badform"
  | "elsewhere"
  | "drifted";

export interface Step {
  readonly k: number;
  readonly n: number;
}

export interface IssueNode {
  readonly key: string;
  readonly aliases: readonly string[];
  readonly form: string | undefined;
  readonly kind: "issue" | "pending" | "unlinked";
  readonly problem: Problem | undefined;
  readonly parent: string | undefined;
  readonly parentForm: string;
  readonly depth: number;
  readonly topic: string;
  readonly number: number | undefined;
  readonly k: number | undefined;
  readonly n: number | undefined;
  readonly summary: string;
  readonly delivers: string;
  readonly status: string;
  readonly reason: string;
  readonly assignee: string;
  readonly prs: readonly number[];
  readonly path: readonly Step[];
  readonly owner: string;
  readonly lane: string;
  readonly queue: QueueLink | undefined;
  readonly blockedBy: readonly string[];
  readonly leaf: readonly (readonly [string, Json])[];
  readonly children: readonly IssueNode[];
  readonly dropped: number;
  readonly unfunded: number;
}

export interface QueueLink {
  readonly form: string;
  readonly entry: string;
  readonly state: string;
  readonly priority: string;
  readonly attention: string;
  readonly stateAt: string;
}

export interface RootRow {
  readonly form: string;
  readonly topic: string;
  readonly status: string;
  readonly updatedAt: string;
}

export interface Forest {
  readonly roots: readonly IssueNode[];
  readonly byKey: ReadonlyMap<string, IssueNode>;
  readonly problems: readonly IssueNode[];
  readonly unfunded: number;
}

interface Entry {
  readonly id: string;
  readonly form: string;
  readonly badForm: boolean;
  readonly state: string;
  readonly number: number | undefined;
  readonly k: number | undefined;
  readonly summary: string;
  readonly status: string;
}

const LEAF_KEYS = [
  "contract",
  "live_change",
  "repro",
  "evidence",
  "files",
  "verify",
  "must_not_break",
  "size",
  "risks",
  "assumptions",
  "critical_paths",
  "needs",
  "mutation",
  "why",
  "approach",
] as const;

const blank = (v: Json | undefined): boolean =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

function whole(v: Json | undefined): number | undefined {
  if (typeof v === "number" && Number.isInteger(v)) return v;
  if (typeof v === "string" && /^#?\d+$/.test(v.trim())) return Number(v.trim().replace("#", ""));
  return undefined;
}

function praxisOf(root: JsonObject): JsonObject | undefined {
  const nested = isObject(root.praxis) ? root.praxis : undefined;
  const flat: Record<string, Json> = {};
  for (const [key, value] of Object.entries(root)) {
    if (key.startsWith("praxis.")) flat[key.slice("praxis.".length)] = value;
  }
  if (!nested && Object.keys(flat).length === 0) return undefined;
  return { ...(nested ?? {}), ...flat };
}

function stepsOf(v: Json | undefined): Step[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((s) => {
    if (!isObject(s)) return [];
    const k = whole(s.k);
    const n = whole(s.n);
    return k === undefined || n === undefined ? [] : [{ k, n }];
  });
}

export const CHILDREN_CAP = 500;

export const FOREST_CAP = 5000;

export const ROOTS_CAP = 32;

const FORM_ID = /^@[0-9a-f]{32}$/;

export const isFormId = (v: unknown): v is string => typeof v === "string" && FORM_ID.test(v);

function entriesOf(
  v: Json | undefined,
  room: number,
): { entries: Entry[]; dropped: number; unfunded: number; spent: number } {
  if (!Array.isArray(v)) return { entries: [], dropped: 0, unfunded: 0, spent: 0 };
  const listed = Math.min(v.length, CHILDREN_CAP);
  const taken = Math.min(listed, room);
  const entries = v.slice(0, taken).flatMap((c): Entry[] => {
    const bare = whole(c);
    if (bare !== undefined && !isObject(c)) {
      return [
        {
          id: "",
          form: "",
          badForm: false,
          state: "",
          number: bare,
          k: undefined,
          summary: "",
          status: "",
        },
      ];
    }
    if (!isObject(c)) return [];
    const named = text(c.form);
    const form = isFormId(named) ? named : "";
    return [
      {
        id: text(c.id),
        form,
        badForm: named !== "" && !form,
        state: text(c.state),
        number: whole(c.number),
        k: whole(c.k),
        summary: text(c.summary),
        status: text(c.status),
      },
    ];
  });
  return { entries, dropped: v.length - listed, unfunded: listed - taken, spent: taken };
}

function queueOf(v: Json | undefined): QueueLink | undefined {
  if (!isObject(v)) return undefined;
  const priority = typeof v.priority === "number" ? String(v.priority) : text(v.priority);
  const q = {
    form: text(v.form),
    entry: text(v.entry),
    state: text(v.state),
    priority,
    attention: text(v.attention),
    stateAt: text(v.state_at),
  };
  return q.form || q.entry || q.state ? q : undefined;
}

const formsIn = (v: Json | undefined): string[] =>
  Array.isArray(v)
    ? [...new Set(v.flatMap((x) => (typeof x === "string" && x.startsWith("@") ? [x] : [])))]
    : [];

export function rootRowsOf(root: JsonObject): RootRow[] {
  const listed = Array.isArray(root.rows) ? root.rows : Object.values(root);
  const rows = listed.flatMap((r): RootRow[] =>
    isObject(r) && text(r.form)
      ? [
          {
            form: text(r.form),
            topic: text(r.topic),
            status: text(r.status),
            updatedAt: text(r.updated_at),
          },
        ]
      : [],
  );
  return rows.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
}

const PROBLEM_OF: Record<Exclude<Look, "ready" | "loading">, Problem> = {
  refused: "refused",
  gone: "gone",
  unreadable: "unreadable",
  failed: "failed",
};

function parentFormOf(root: JsonObject): string {
  const p = praxisOf(root);
  return text(p?.parent_form);
}

export function topOf(form: string, look: (form: string) => FormLook): string {
  const seen = new Set<string>();
  let at = form;
  for (;;) {
    seen.add(at);
    const read = look(at);
    const up = read.look === "ready" ? parentFormOf(read.root) : "";
    if (!isFormId(up) || seen.has(up)) return at;
    at = up;
  }
}

interface Frame {
  readonly seed: Seed;
  readonly parent: string | undefined;
  readonly depth: number;
  readonly key: string;
  readonly aliases: readonly string[];
  readonly kind: IssueNode["kind"];
  readonly problem: Problem | undefined;
  readonly p: JsonObject | undefined;
  readonly grows: boolean;
  readonly kids: readonly Seed[];
  next: number;
  readonly children: IssueNode[];
}

interface Seed {
  readonly form: string;
  readonly claimer: string;
  readonly row: RootRow | undefined;
  readonly entry: Entry | undefined;
  readonly entryIndex: number;
}

interface Parsed {
  readonly read: FormLook;
  readonly p: JsonObject | undefined;
  readonly entries: readonly Entry[];
  readonly dropped: number;
  readonly unfunded: number;
}

function parser(
  look: (form: string) => FormLook,
  cap: number,
): { parsed: (form: string) => Parsed; unfunded: () => number } {
  const memo = new Map<string, Parsed>();
  let left = cap;
  let unfunded = 0;
  const parsed = (form: string): Parsed => {
    let got = memo.get(form);
    if (!got) {
      const read = look(form);
      const p = read.look === "ready" ? praxisOf(read.root) : undefined;
      const { entries, dropped, unfunded: over, spent } = entriesOf(p?.children, left);
      left -= spent;
      unfunded += over;
      got = { read, p, entries, dropped, unfunded: over };
      memo.set(form, got);
    }
    return got;
  };
  return { parsed, unfunded: () => unfunded };
}

function reachOf(
  starts: readonly string[],
  parsed: (form: string) => Parsed,
  graftsOf: (form: string) => readonly string[],
): { reached: string[]; listers: Map<string, Set<string>> } {
  const listers = new Map<string, Set<string>>();
  const seen = new Set<string>();
  const queue = [...starts];
  for (let i = 0; i < queue.length; i++) {
    const form = queue[i]!;
    if (seen.has(form)) continue;
    seen.add(form);
    const { p, entries } = parsed(form);
    if (!p) continue;
    for (const e of entries) {
      if (!e.form) continue;
      const by = listers.get(e.form);
      if (by) by.add(form);
      else listers.set(e.form, new Set([form]));
      queue.push(e.form);
    }
    queue.push(...graftsOf(form));
  }
  return { reached: [...seen], listers };
}

const opens = (problem: Problem | undefined): boolean =>
  problem === undefined || problem === "drifted";

export function forestOf(o: {
  rows: readonly RootRow[];
  extra: readonly string[];
  look: (form: string) => FormLook;
  cap?: number;
}): Forest {
  const byKey = new Map<string, IssueNode>();
  const problems: IssueNode[] = [];
  const claimed = new Set<string>();
  const cap = o.cap ?? FOREST_CAP;
  const rows = o.rows.slice(0, cap);
  const rowSeed = (row: RootRow, i: number): Seed =>
    isFormId(row.form)
      ? { form: row.form, claimer: "", row, entry: undefined, entryIndex: i }
      : {
          form: "",
          claimer: "",
          row,
          entry: {
            id: "",
            form: "",
            badForm: true,
            state: "",
            number: undefined,
            k: undefined,
            summary: "",
            status: "",
          },
          entryIndex: i,
        };
  const extra = o.extra.filter(isFormId);
  const seeds: Seed[] = [
    ...rows.map(rowSeed),
    ...extra.map((form) => ({
      form,
      claimer: "",
      row: undefined,
      entry: undefined,
      entryIndex: 0,
    })),
  ];
  const rowOf = new Map(rows.filter((r) => isFormId(r.form)).map((r) => [r.form, r] as const));
  const { parsed, unfunded } = parser(o.look, cap - rows.length);
  const grafts = new Map<string, string[]>();
  for (const seed of new Set(seeds.flatMap((s) => (s.form ? [s.form] : [])))) {
    const up = text(parsed(seed).p?.parent_form);
    if (!up || up === seed) continue;
    const list = grafts.get(up);
    if (list) list.push(seed);
    else grafts.set(up, [seed]);
  }
  const graftsOf = (form: string): readonly string[] => grafts.get(form) ?? [];
  const { reached, listers } = reachOf(
    seeds.flatMap((s) => (s.form ? [s.form] : [])),
    parsed,
    graftsOf,
  );
  const inForest = new Set(reached);
  const seedForms = new Set(seeds.map((s) => s.form));
  const ownOf = (form: string): string => {
    const { read, p } = parsed(form);
    return read.look === "ready" ? text(p?.parent_form) : "";
  };
  const ownHome = (child: string): string => {
    const own = ownOf(child);
    return own &&
      inForest.has(own) &&
      (listers.get(child)?.has(own) || graftsOf(own).includes(child))
      ? own
      : "";
  };
  const soleClaim = (child: string): boolean => !rowOf.has(child) && listers.get(child)?.size === 1;
  const claimOk = (parent: string, child: string): boolean => {
    const home = ownHome(child);
    return home ? home === parent : soleClaim(child);
  };
  const under = new Set(reached.filter((f) => ownHome(f) !== "" || soleClaim(f)));

  const pendingKeys = new Set<string>();
  const onPath = new Set<string>();

  const open = (seed: Seed, parent: string | undefined, depth: number): Frame => {
    const { form, entry } = seed;
    const pendingId = entry?.id ?? "";
    const { read, p, entries } = form
      ? parsed(form)
      : { read: { look: "loading", root: {} } as FormLook, p: undefined, entries: [] };
    const badForm = !form && entry?.badForm === true;
    const kind: IssueNode["kind"] = form
      ? "issue"
      : entry?.state === "pending"
        ? "pending"
        : "unlinked";
    let problem: Problem | undefined;
    if (form && onPath.has(form)) problem = "cycle";
    else if (form && seed.claimer && !claimOk(seed.claimer, form)) problem = "elsewhere";
    else if (form && claimed.has(form)) problem = "twice";
    else if (!form && pendingId && pendingKeys.has(pendingId)) problem = "twice";
    else if (form && read.look !== "ready") {
      problem = read.look === "loading" ? "loading" : PROBLEM_OF[read.look];
    } else if (form && !p) problem = "malformed";
    else if (badForm) problem = "badform";
    else if (form && ownOf(form) && !ownHome(form) && !seedForms.has(form)) problem = "drifted";
    const again = problem === "cycle" || problem === "twice" || problem === "elsewhere";
    const grows = p !== undefined && opens(problem);
    if (form && !again) claimed.add(form);
    if (pendingId && !again) pendingKeys.add(pendingId);
    const own =
      form ||
      (pendingId ? "pending:" + pendingId : "entry:" + (parent ?? "") + ":" + seed.entryIndex);
    const key = again ? own + "~" + (parent ?? "") + ":" + seed.entryIndex : own;
    const aliases =
      !again && pendingId && key !== "pending:" + pendingId ? ["pending:" + pendingId] : [];
    const kids: Seed[] = [];
    if (grows) {
      onPath.add(form);
      entries.forEach((e, i) =>
        kids.push({ form: e.form, claimer: form, row: undefined, entry: e, entryIndex: i }),
      );
      const listed = new Set(entries.map((e) => e.form));
      graftsOf(form)
        .filter((g) => !listed.has(g))
        .forEach((g, i) =>
          kids.push({
            form: g,
            claimer: "",
            row: rowOf.get(g),
            entry: undefined,
            entryIndex: entries.length + i,
          }),
        );
    }
    return {
      seed,
      parent,
      depth,
      key,
      aliases,
      kind,
      problem,
      p,
      grows,
      kids,
      next: 0,
      children: [],
    };
  };

  const close = (f: Frame): IssueNode => {
    const { seed, parent, depth, key, aliases, kind, problem, p, grows, children } = f;
    const { form, row, entry } = seed;
    if (grows) onPath.delete(form);
    const held = grows ? parsed(form) : undefined;
    const queue = queueOf(p?.queue);
    const leaf = p
      ? LEAF_KEYS.flatMap((name): (readonly [string, Json])[] =>
          blank(p[name]) ? [] : [[name, p[name]!] as const],
        )
      : [];
    const node: IssueNode = {
      key,
      aliases,
      form: form || undefined,
      kind,
      problem,
      parent,
      parentForm: text(p?.parent_form),
      depth,
      topic: text(p?.topic) || row?.topic || "",
      number: whole(p?.number) ?? entry?.number,
      k: whole(p?.k) ?? entry?.k,
      n: whole(p?.n),
      summary: text(p?.summary) || entry?.summary || "",
      delivers: text(p?.delivers),
      status:
        text(p?.status) ||
        queue?.state ||
        entry?.status ||
        row?.status ||
        (kind === "pending" ? "pending" : ""),
      reason: text(p?.reason),
      assignee: text(p?.assignee),
      prs: Array.isArray(p?.prs)
        ? (p!.prs as readonly Json[]).flatMap((x) => (whole(x) === undefined ? [] : [whole(x)!]))
        : [],
      path: stepsOf(p?.path),
      owner: text(p?.owner),
      lane: text(p?.lane),
      queue,
      blockedBy: formsIn(p?.blocked_by),
      leaf,
      children,
      dropped: held?.dropped ?? 0,
      unfunded: held?.unfunded ?? 0,
    };
    for (const name of [key, ...aliases]) if (!byKey.has(name)) byKey.set(name, node);
    if (problem && problem !== "loading") problems.push(node);
    return node;
  };

  const build = (seed: Seed): IssueNode => {
    const stack: Frame[] = [open(seed, undefined, 0)];
    for (;;) {
      const f = stack[stack.length - 1]!;
      const kid = f.kids[f.next];
      if (kid) {
        f.next++;
        stack.push(open(kid, f.key, f.depth + 1));
        continue;
      }
      stack.pop();
      const node = close(f);
      const up = stack[stack.length - 1];
      if (!up) return node;
      up.children.push(node);
    }
  };

  const placed: [number, IssueNode][] = [];
  const plant = (underOk: boolean): void =>
    seeds.forEach((seed, i) => {
      if (
        (seed.form && claimed.has(seed.form)) ||
        (!underOk && under.has(seed.form)) ||
        (underOk && !seed.form)
      )
        return;
      placed.push([i, build(seed)]);
    });
  plant(false);
  plant(true);
  reached.forEach((form, i) => {
    if (!claimed.has(form)) {
      placed.push([
        seeds.length + i,
        build({ form, claimer: "", row: rowOf.get(form), entry: undefined, entryIndex: 0 }),
      ]);
    }
  });
  return {
    roots: placed.sort((a, b) => a[0] - b[0]).map(([, node]) => node),
    byKey,
    problems,
    unfunded: unfunded() + o.rows.length - rows.length,
  };
}

const SETTLED = new Set(["done", "resolved", "cancelled"]);

export const openByDefault = (node: IssueNode): boolean =>
  node.depth === 0 && node.children.length > 0 && !SETTLED.has(node.status);

export function trailOf(forest: Forest, key: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (
    let at = forest.byKey.get(key)?.parent;
    at && !seen.has(at);
    at = forest.byKey.get(at)?.parent
  ) {
    seen.add(at);
    out.push(at);
  }
  return out;
}

export const isOpen = (node: IssueNode, openness: ReadonlyMap<string, boolean>): boolean =>
  node.children.length > 0 && (openness.get(node.key) ?? openByDefault(node));

export function rowsOf(forest: Forest, openness: ReadonlyMap<string, boolean>): IssueNode[] {
  const rows: IssueNode[] = [];
  const stack = [...forest.roots].reverse();
  for (let node = stack.pop(); node; node = stack.pop()) {
    rows.push(node);
    if (isOpen(node, openness)) {
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]!);
    }
  }
  return rows;
}

export function countsOf(forest: Forest): {
  total: number;
  byStatus: [string, number][];
  pending: number;
} {
  const counts = new Map<string, number>();
  let total = 0;
  let pending = 0;
  const seen = new Set<IssueNode>();
  for (const node of forest.byKey.values()) {
    if (
      seen.has(node) ||
      node.problem === "cycle" ||
      node.problem === "twice" ||
      node.problem === "elsewhere"
    )
      continue;
    seen.add(node);
    total++;
    if (node.kind === "pending") pending++;
    counts.set(node.status || "unknown", (counts.get(node.status || "unknown") ?? 0) + 1);
  }
  const rank = (s: string): number => {
    const i = (STATUSES as readonly string[]).indexOf(s);
    return i < 0 ? STATUSES.length : i;
  };
  return {
    total,
    pending,
    byStatus: [...counts].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0])),
  };
}

export function blocksOf(forest: Forest): ReadonlyMap<string, readonly string[]> {
  const out = new Map<string, string[]>();
  const seen = new Set<IssueNode>();
  for (const node of forest.byKey.values()) {
    if (seen.has(node)) continue;
    seen.add(node);
    for (const b of new Set(node.blockedBy)) {
      const list = out.get(b);
      if (list) list.push(node.key);
      else out.set(b, [node.key]);
    }
  }
  return out;
}
