import type {
  TreeAction,
  TreeDetail,
  TreeInput,
  TreeItem,
  TreeOutcome,
  TreeSnapshot,
  TreeSource,
  TreeStanding,
} from "zanni-react";
import type { AriaClient, TreeState } from "figaro-forms/aria";
import { boundFormAtom, treeAtom } from "figaro-forms/aria/jotai";
import { connectionLinkAtom } from "zanni-react/jotai/state/link";
import type { createStore } from "jotai";
import { answerAction, type Answer } from "./answer";
import type { Drawn, FormRead, Place, ReadForm, Work } from "./drawn";
import { INDEX_NAME } from "./august";
import { lookOf } from "./read-words";
import { rolesOf } from "./roles";
import { formId } from "./charter";

const ANSWERED = { word: "answered", tone: "good" } as const;
const GATHER_MS = 40;
const PATIENCE_MS = 1500;
const TIMER_MAX_MS = 2 ** 31 - 1;

export interface Forms {
  read(form: string): FormRead;
  watch(form: string, changed: () => void): () => void;
  live(): boolean;
  arias(): TreeState;
  roles(): readonly string[] | undefined;
  indexes(): readonly string[] | undefined;
  watchRest(changed: () => void): () => void;
}

export function formsOf(client: AriaClient, store: ReturnType<typeof createStore>): Forms {
  const link = connectionLinkAtom(client);
  const named = (wanted: (name: string) => boolean): string[] | undefined => {
    const tree = store.get(treeAtom(client));
    if (!tree.ready && tree.nodes.size === 0) return undefined;
    return rolesOf(tree).filter((r) => wanted(r.name)).map((r) => formId(r.id));
  };
  return {
    read: (form) => {
      const got = lookOf(store.get(boundFormAtom(client, form)));
      if (got.look === "ready") return { look: "ready", root: got.root };
      return { look: got.look === "failed" ? "unreadable" : got.look };
    },
    watch: (form, changed) => store.sub(boundFormAtom(client, form), changed),
    live: () => store.get(link) === "live",
    arias: () => store.get(treeAtom(client)),
    roles: () => named(() => true),
    indexes: () => named((name) => name.startsWith(INDEX_NAME)),
    watchRest: (changed) => {
      const leaves = [store.sub(link, changed), store.sub(treeAtom(client), changed)];
      return () => leaves.forEach((leave) => leave());
    },
  };
}

const sameNodes = (was: readonly TreeItem[], now: readonly TreeItem[]): boolean =>
  was.length === now.length && was.every((n, i) => sameNode(n, now[i] as TreeItem));

const sameNode = (a: TreeItem, b: TreeItem): boolean =>
  a === b || (a.id === b.id && JSON.stringify(a) === JSON.stringify(b));

export type Draw = (
  roots: readonly string[],
  read: ReadForm,
  now: number,
  before: Drawn | undefined,
  opened: ReadonlySet<string>,
) => Drawn;

export class FormsSource implements TreeSource {
  private readonly heard = new Set<() => void>();
  private readonly watched = new Map<string, () => void>();
  private readonly opened = new Set<string>();
  private readonly answered = new Set<string>();
  private readonly lastRead = new Map<string, FormRead>();
  private tree: Drawn | undefined;
  private shot: TreeSnapshot = { nodes: [], standing: "loading", left: 0 };
  private unwatchRest: (() => void) | undefined;
  private clock: ReturnType<typeof setTimeout> | undefined;
  private due = false;
  private broke = "";
  private settled = false;
  private stood = false;
  private read: { of: number; done: number } = { of: 0, done: 0 };
  private patience: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly forms: Forms,
    private readonly roots: () => readonly string[] | undefined,
    private readonly draw: Draw,
    private readonly answer?: Answer,
  ) {}

  snapshot = (): TreeSnapshot => this.shot;

  fault = (): string => this.broke;

  progress = (): { readonly of: number; readonly done: number } => this.read;

  subscribe = (changed: () => void): (() => void) => {
    this.heard.add(changed);
    if (this.heard.size === 1) {
      this.unwatchRest = this.forms.watchRest(this.soon);
      this.redraw();
    }
    return () => {
      this.heard.delete(changed);
      if (this.heard.size === 0) this.rest();
    };
  };

  open = (id: string): void => {
    if (this.opened.has(id)) return;
    this.opened.add(id);
    this.soon();
  };

  detail = (id: string): TreeDetail | undefined => this.tree?.details.get(id)?.(Date.now());

  work = (id: string): Work | undefined => this.tree?.works?.get(id);

  place = (id: string): Place | undefined => this.tree?.spots?.get(id);

  actions = (id: string): readonly TreeAction[] => {
    const question = this.answer && !this.answered.has(id) && this.tree?.questions?.get(id);
    return question ? [answerAction(question)] : [];
  };

  act = async (id: string, _action: string, input: TreeInput): Promise<TreeOutcome> => {
    const question = this.tree?.questions?.get(id);
    if (!this.answer || !question) return { ok: false, said: "This is not open any more." };
    const outcome = await this.answer(question, input);
    if (outcome.ok) {
      this.answered.add(id);
      this.soon();
    }
    return outcome;
  };

  private rest(): void {
    clearTimeout(this.clock);
    clearTimeout(this.patience);
    this.patience = undefined;
    this.unwatchRest?.();
    for (const leave of this.watched.values()) leave();
    this.watched.clear();
  }

  private readonly soon = (): void => {
    if (this.due) return;
    this.due = true;
    const later = this.settled ? queueMicrotask : (f: () => void) => setTimeout(f, GATHER_MS);
    later(() => {
      this.due = false;
      if (this.heard.size > 0) this.redraw();
    });
  };

  private readonly settle = (): void => {
    if (this.settled) return;
    this.settled = true;
    if (this.heard.size > 0) this.redraw();
  };

  private withAnswers({ nodes, questions }: Drawn): readonly TreeItem[] {
    for (const id of this.answered) {
      if (!questions?.has(id)) this.answered.delete(id);
    }
    if (this.answered.size === 0) return nodes;
    return nodes.map((n) => (this.answered.has(n.id) ? { ...n, state: ANSWERED } : n));
  }

  private drawnOr(draw: () => Drawn): Drawn {
    try {
      const drawn = draw();
      this.broke = "";
      return drawn;
    } catch (e) {
      this.broke = e instanceof Error ? e.message : String(e);
      return this.tree ?? { nodes: [], details: new Map(), left: 0, nextAt: Infinity };
    }
  }

  private redraw(): void {
    const asked = new Map<string, FormRead["look"]>();
    const read = (form: string): FormRead => {
      if (!this.watched.has(form)) this.watched.set(form, this.forms.watch(form, this.soon));
      const now = this.forms.read(form);
      const got = now.look === "loading" ? (this.lastRead.get(form) ?? now) : now;
      if (got.look === "ready") this.lastRead.set(form, got);
      else this.lastRead.delete(form);
      asked.set(form, got.look);
      return got;
    };
    const now = Date.now();
    const roots = this.roots();
    const before = this.stood ? this.tree : undefined;
    const drawn = this.drawnOr(() => this.draw(roots ?? [], read, now, before, this.opened));
    this.tree = { ...drawn, nodes: this.withAnswers(drawn) };
    for (const [form, leave] of [...this.watched]) {
      if (this.broke || asked.has(form)) continue;
      leave();
      this.watched.delete(form);
      this.lastRead.delete(form);
    }
    const waiting = [...asked.values()].filter((look) => look === "loading").length;
    const done = asked.size - waiting;
    if (roots && waiting === 0) this.settled = true;
    if (roots && !this.settled) this.patience ??= setTimeout(this.settle, PATIENCE_MS);
    this.read = { of: asked.size, done };
    this.stood = this.settled;
    const { left, plan } = this.tree;
    const nodes = sameNodes(this.shot.nodes, this.tree.nodes) ? this.shot.nodes : this.tree.nodes;
    const standing = this.standing(roots ?? [], asked);
    this.shot = { nodes, ...(plan && { plan }), standing, left };
    clearTimeout(this.clock);
    const wait = this.tree.nextAt - now;
    if (Number.isFinite(wait)) this.clock = setTimeout(this.soon, Math.min(wait, TIMER_MAX_MS));
    for (const h of [...this.heard]) h();
  }

  private standing(
    roots: readonly string[],
    asked: ReadonlyMap<string, FormRead["look"]>,
  ): TreeStanding {
    const looks = roots.map((r) => asked.get(r));
    if (looks.length > 0 && looks.every((l) => l === "refused")) return "refused";
    if (looks.length > 0 && looks.every((l) => l === "gone")) return "gone";
    if (!this.settled) return "loading";
    return this.forms.live() ? "live" : "stale";
  }
}
