import type { Json } from "figaro-forms";

export const DEMO_ROOTS = "@praxis-demo-roots";
export const DEMO_EVERY_MS = 2800;

export interface DemoDoor {
  setForm(id: string, root: Record<string, Json>): void;
  dropForm(id: string): void;
}

interface Kid {
  readonly id: string;
  readonly k: number;
  readonly summary: string;
  number?: number;
  lost?: string;
}

interface Draft {
  readonly number: number;
  readonly topic: string;
  readonly k: number;
  readonly n: number;
  readonly parent?: number;
  summary: string;
  delivers: string;
  status: string;
  assignee: string;
  reason: string;
  prs: number[];
  leaf: Record<string, Json>;
  kids: Kid[];
}

export const formOf = (number: number): string => "@7e1a" + String(number).padStart(28, "0");

type Seed = Pick<Draft, "number" | "topic" | "summary"> & Partial<Omit<Draft, "number" | "topic" | "summary">>;

class World {
  readonly drafts = new Map<number, Draft>();
  readonly roots: number[] = [];

  add(seed: Seed): void {
    this.drafts.set(seed.number, { k: 0, n: 0, delivers: "", status: "claimed", assignee: "", reason: "", prs: [], leaf: {}, kids: [], ...seed });
  }

  edit(number: number, patch: Partial<Draft>): void {
    Object.assign(this.drafts.get(number)!, patch);
  }

  split(number: number, kids: { id: string; k: number; summary: string }[]): void {
    const d = this.drafts.get(number)!;
    d.status = "split";
    d.kids.push(...kids.map((k) => ({ ...k })));
  }

  mint(parent: number, id: string, seed: Seed): void {
    this.drafts.get(parent)!.kids.find((k) => k.id === id)!.number = seed.number;
    this.add({ parent, ...seed });
  }

  lose(parent: number, kid: Kid): void {
    this.drafts.get(parent)!.kids.push(kid);
  }

  forms(): Map<string, Record<string, Json>> {
    const out = new Map<string, Record<string, Json>>();
    out.set(DEMO_ROOTS, {
      rows: this.roots.map((n): Json => {
        const d = this.drafts.get(n)!;
        return { form: formOf(n), topic: d.topic, status: d.status, updated_at: "2026-12-06T09:00:00Z" };
      }),
    });
    for (const d of this.drafts.values()) out.set(formOf(d.number), this.render(d));
    return out;
  }

  private render(d: Draft): Record<string, Json> {
    const children = d.kids.map((kid): Json => {
      if (kid.lost) return { id: kid.id, state: "minted", number: kid.number ?? 0, k: kid.k, summary: kid.summary, status: "claimed", form: kid.lost };
      const real = kid.number === undefined ? undefined : this.drafts.get(kid.number);
      if (!real) return { id: kid.id, state: "pending", k: kid.k, summary: kid.summary, status: "claimed" };
      return { id: kid.id, state: "minted", number: real.number, k: kid.k, summary: kid.summary, status: real.status, form: formOf(real.number) };
    });
    const praxis: Record<string, Json> = { topic: d.topic, k: d.k, n: d.n, number: d.number, summary: d.summary, delivers: d.delivers, status: d.status };
    if (d.parent !== undefined) {
      praxis.parent = d.parent;
      praxis.parent_form = formOf(d.parent);
    }
    if (d.assignee) praxis.assignee = d.assignee;
    if (d.reason) praxis.reason = d.reason;
    if (d.prs.length > 0) praxis.prs = d.prs;
    if (children.length > 0) praxis.children = children;
    Object.assign(praxis, d.leaf);
    return { praxis };
  }
}

interface Step {
  readonly note: string;
  readonly run: (w: World) => void;
}

const SLOPE = "d0d0d0d00001";
const SAPLINGS = "d0d0d0d00002";
const ROWS = "d0d0d0d00003";
const NURSERIES = "d0d0d0d00004";
const ORDER = "d0d0d0d00005";
const LABELS = "d0d0d0d00006";

const START: Step = {
  note: "two trees to begin with",
  run: (w) => {
    w.add({ number: 200, topic: "cider", summary: "Press the autumn cider", delivers: "Forty bottles of cider, labelled", n: 3 });
    w.edit(200, { status: "split", kids: [{ id: "c1de00000001", k: 1, number: 201, summary: "Sort the windfall apples" }, { id: "c1de00000002", k: 2, number: 202, summary: "Mill the pressing run" }, { id: "c1de00000003", k: 3, number: 203, summary: "Bottle and label" }] });
    w.add({ number: 201, topic: "cider", parent: 200, k: 1, n: 3, summary: "Sort the windfall apples", status: "done", delivers: "Sound apples in one crate", assignee: "ant-1" });
    w.add({ number: 202, topic: "cider", parent: 200, k: 2, n: 3, summary: "Mill the pressing run", status: "pr-open", prs: [41], assignee: "ant-3", delivers: "One pressing run milled" });
    w.add({
      number: 203,
      topic: "cider",
      parent: 200,
      k: 3,
      n: 3,
      summary: "Bottle and label",
      delivers: "Bottles filled and labelled",
      leaf: { owner: "Cellar Keeper", queue: { form: "@praxis-demo-queue", entry: "c1de0000a203", state: "posted", priority: 2, attention: "owner", state_at: "2026-12-06T09:00:00Z" }, blocked_by: [formOf(202)] },
    });
    w.add({ number: 100, topic: "orchard", summary: "Plan the orchard planting", delivers: "A planting plan the whole row follows" });
    w.roots.push(100, 200);
  },
};

const STEPS: readonly Step[] = [
  {
    note: "100 splits into three pieces, none created yet",
    run: (w) =>
      w.split(100, [
        { id: SLOPE, k: 1, summary: "Survey the slope" },
        { id: SAPLINGS, k: 2, summary: "Order the saplings" },
        { id: ROWS, k: 3, summary: "Dig the rows" },
      ]),
  },
  { note: "the first piece is created", run: (w) => w.mint(100, SLOPE, { number: 101, topic: "orchard", k: 1, n: 3, summary: "Survey the slope", delivers: "A map of wet and dry ground" }) },
  {
    note: "the other two are created",
    run: (w) => {
      w.mint(100, SAPLINGS, { number: 102, topic: "orchard", k: 2, n: 3, summary: "Order the saplings", delivers: "Saplings on order from one nursery" });
      w.mint(100, ROWS, {
        number: 103,
        topic: "orchard",
        k: 3,
        n: 3,
        summary: "Dig the rows",
        delivers: "Twelve rows dug and marked",
        leaf: { files: ["rows/layout.txt"], verify: ["count-rows --expect 12"], must_not_break: ["the gate stays shut"], size: "S", risks: ["rain"], why: "Nothing else can be planted until the rows exist." },
      });
    },
  },
  { note: "101 is picked up", run: (w) => w.edit(101, { status: "in-progress", assignee: "ant-7" }) },
  {
    note: "102 splits in two",
    run: (w) =>
      w.split(102, [
        { id: NURSERIES, k: 1, summary: "Compare the nurseries" },
        { id: ORDER, k: 2, summary: "Place the order" },
      ]),
  },
  {
    note: "the pieces of 102 are created",
    run: (w) => {
      w.mint(102, NURSERIES, { number: 104, topic: "orchard", parent: 102, k: 1, n: 2, summary: "Compare the nurseries", delivers: "A one-page comparison", assignee: "ant-9", status: "in-progress" });
      w.mint(102, ORDER, { number: 105, topic: "orchard", parent: 102, k: 2, n: 2, summary: "Place the order", delivers: "An order confirmation" });
    },
  },
  {
    note: "203 is picked up and a label piece is listed whose form is not there",
    run: (w) => {
      w.edit(203, { status: "in-progress", assignee: "ant-5" });
      w.lose(200, { id: LABELS, k: 4, number: 204, summary: "Print the bottle labels", lost: formOf(299) });
    },
  },
  { note: "202 merges", run: (w) => w.edit(202, { status: "done" }) },
  { note: "104 opens a pull request", run: (w) => w.edit(104, { status: "pr-open", prs: [52] }) },
  { note: "105 is closed without one", run: (w) => w.edit(105, { status: "resolved", reason: "wont-do" }) },
  {
    note: "104 merges and 102 is done",
    run: (w) => {
      w.edit(104, { status: "done" });
      w.edit(102, { status: "done" });
    },
  },
  { note: "101 hands off", run: (w) => w.edit(101, { status: "handoff" }) },
  { note: "103 is picked up", run: (w) => w.edit(103, { status: "in-progress", assignee: "ant-2" }) },
  {
    note: "everything lands",
    run: (w) => {
      for (const n of [101, 103, 203, 100, 200]) w.edit(n, { status: "done" });
    },
  },
];

export interface DemoState {
  readonly index: number;
  readonly total: number;
  readonly playing: boolean;
  readonly note: string;
}

export class DemoRunner {
  readonly total = STEPS.length;
  private world = new World();
  private published = new Map<string, string>();
  private index = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly listeners = new Set<() => void>();
  private state: DemoState;

  constructor(
    private readonly door: DemoDoor,
    private readonly everyMs: number = DEMO_EVERY_MS,
  ) {
    START.run(this.world);
    this.publish();
    this.state = this.snapshotNow(false);
  }

  readonly subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  readonly snapshot = (): DemoState => this.state;

  next(): boolean {
    const step = STEPS[this.index];
    if (!step) {
      this.pause();
      return false;
    }
    step.run(this.world);
    this.index++;
    this.publish();
    if (this.index >= STEPS.length) this.stop();
    this.emit(this.timer !== undefined);
    return true;
  }

  play(): void {
    if (this.timer !== undefined || this.index >= STEPS.length) return;
    this.timer = setInterval(() => this.next(), this.everyMs);
    this.emit(true);
  }

  pause(): void {
    this.stop();
    this.emit(false);
  }

  restart(): void {
    this.stop();
    this.world = new World();
    this.index = 0;
    START.run(this.world);
    const kept = this.world.forms();
    for (const id of [...this.published.keys()]) {
      if (kept.has(id)) continue;
      this.published.delete(id);
      this.door.dropForm(id);
    }
    this.publish();
    this.emit(false);
    this.play();
  }

  dispose(): void {
    this.stop();
    this.listeners.clear();
  }

  private stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  private publish(): void {
    for (const [id, root] of this.world.forms()) {
      const text = JSON.stringify(root);
      if (this.published.get(id) === text) continue;
      this.published.set(id, text);
      this.door.setForm(id, root);
    }
  }

  private snapshotNow(playing: boolean): DemoState {
    return { index: this.index, total: this.total, playing, note: this.index === 0 ? START.note : STEPS[this.index - 1]!.note };
  }

  private emit(playing: boolean): void {
    this.state = this.snapshotNow(playing);
    for (const fn of [...this.listeners]) fn();
  }
}
