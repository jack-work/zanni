import type {
  TreeDetail,
  TreeFace,
  TreeFact,
  TreeItem,
  TreeNote,
  TreeSection,
  TreeWord,
} from "zanni-react";
import { TREE_NODES_MAX } from "zanni-react";
import type { Question } from "./answer";
import { FAULT, type Drawn, type ReadForm, type Voice, type Work } from "./drawn";

type Obj = Readonly<Record<string, unknown>>;

const FORM_ID = /^@[0-9a-f]{8,32}$/;

const ENDED: Record<string, TreeWord> = {
  DONE: { word: "done", tone: "good" },
  WONT_DO: { word: "won't do", tone: "off" },
  OBSOLETE: { word: "obsolete", tone: "off" },
  SUPERSEDED: { word: "superseded", tone: "off" },
};

const obj = (v: unknown): Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {};
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const at = (v: unknown): number => Date.parse(str(v));

export const refId = (ref: string): string => ref.slice(ref.indexOf("#") + 1);

const ownId = (id: string): string => id.slice(id.lastIndexOf(">") + 1);

export function actorName(v: unknown): string {
  const actor = obj(v);
  const role = str(obj(actor.role).name);
  if (role) return role;
  const person = str(actor.person);
  if (person) return person.slice(0, 1).toUpperCase() + person.slice(1);
  const figaro = str(actor.figaro);
  return figaro ? "figaro " + figaro.slice(0, 5) : "";
}

function voiceOf(v: unknown): Voice {
  const figaro = str(obj(v).figaro);
  const role = str(obj(obj(v).role).form);
  return { name: actorName(v), ...(figaro && { figaro }), ...(role && { role }) };
}

function voicesOf(issue: Obj): Pick<Work, "asked" | "said"> {
  const { by } = obj(issue.asked);
  if (by === undefined) return {};
  const said = Object.entries(obj(issue.comments)).map(
    ([id, c]) => [id, voiceOf(obj(c).by)] as const,
  );
  return { asked: voiceOf(by), said: new Map(said) };
}

export function away(ms: number): string {
  const minutes = Math.round(Math.abs(ms) / 60_000);
  if (minutes === 0) return "just now";
  const said =
    minutes < 60
      ? minutes + " min"
      : minutes < 48 * 60
        ? Math.floor(minutes / 60) + " h" + (minutes % 60 ? " " + (minutes % 60) + " min" : "")
        : Math.floor(minutes / 1440) + " days";
  return ms < 0 ? said + " ago" : "in " + said;
}

type Texts = ReadonlyMap<string, string>;

const NO_TEXTS: Texts = new Map();

function textOf(v: Obj, texts: Texts, short = "text"): string {
  const said = str(v[short]);
  const long = str(obj(v[short + "_blob"]).blob);
  if (said || !long) return said;
  return texts.get(long) ?? "The text stands on the form " + long + ".";
}

function longTexts(issue: Obj, read: ReadForm): Texts {
  const close = obj(issue.close);
  const holders = [
    obj(issue.text_blob),
    obj(obj(close.proof).value_blob),
    obj(obj(issue.offered).value_blob),
    ...Object.values(obj(issue.comments)).map((c) => obj(obj(c).text_blob)),
    ...Object.values(obj(issue.praxis)).map((x) => obj(obj(obj(x).evidence).value_blob)),
  ];
  const texts = new Map<string, string>();
  for (const form of holders.map((b) => str(b.blob)).filter((f) => FORM_ID.test(f))) {
    const got = read(form);
    const text = got.look === "ready" ? str(obj(got.root.august_blob).text) : "";
    const why = got.look === "ready" ? "holds no text" : "is " + FAULT[got.look];
    texts.set(form, text || "The text stands on the form " + form + ", which " + why + ".");
  }
  return texts;
}

const URGENT: TreeWord = { word: "now", tone: "bad" };

interface Placed {
  readonly id: string;
  issue: Obj;
  readonly parent: string | undefined;
  readonly kids: string[];
  fault: string | undefined;
  readonly above?: string;
}

function standingOf(p: Placed, all: ReadonlyMap<string, Placed>, now: number): TreeWord {
  const { issue } = p;
  const state = str(issue.state);
  const type = str(issue.type);
  if (state === "CLOSED") {
    const result = str(obj(issue.close).result);
    if (result === "DONE" && type === "REVIEW") {
      return str(issue.verdict) === "CHANGES"
        ? { word: "asks for changes", tone: "bad" }
        : { word: "passed", tone: "good" };
    }
    if (result === "DONE" && type === "QUESTION") return { word: "answered", tone: "good" };
    return ENDED[result] ?? { word: "closed", tone: "off" };
  }
  if (state === "CLAIMED" && !lapsed(issue, now)) return { word: "claimed", tone: "active" };
  if (state === "REVIEW") return { word: "to be read", tone: "waiting" };
  if (type === "QUESTION") {
    const who = str(issue.answerer);
    return { word: "asks " + (actorName({ person: who }) || "someone"), tone: "waiting" };
  }
  if (state !== "NEW" && state !== "CLAIMED") {
    return { word: state.toLowerCase() || "unknown", tone: "idle" };
  }
  const waits = list(issue.after).some((ref) => {
    const first = all.get(refId(ref));
    return first !== undefined && str(first.issue.state) !== "CLOSED";
  });
  if (waits || at(issue.not_before) > now) return { word: "waiting", tone: "waiting" };
  const blocked = p.kids.some((k) => {
    const kid = all.get(k)?.issue;
    return kid?.blocks === true && str(kid.state) !== "CLOSED";
  });
  return blocked ? { word: "blocked", tone: "blocked" } : { word: "new", tone: "idle" };
}

const lapsed = (issue: Obj, now: number): boolean =>
  str(issue.state) === "CLAIMED" && !(at(obj(issue.claim).until) > now);

const doneOf = (p: Placed, all: ReadonlyMap<string, Placed>): number =>
  p.kids.filter((k) => str(all.get(k)?.issue.state) === "CLOSED").length;

function faceOf(p: Placed, all: ReadonlyMap<string, Placed>): TreeFace {
  if (p.issue.type === "QUESTION") return { kind: "question" };
  const of = p.kids.length;
  return { kind: "issue", ...(of > 0 && { done: doneOf(p, all), of }) };
}

function tagsOf(p: Placed, all: ReadonlyMap<string, Placed>, now: number): TreeWord[] {
  const { issue } = p;
  const tags: TreeWord[] = [];
  const open = str(issue.state) !== "CLOSED";
  if (list(issue.broken).length > 0) tags.push({ word: "broken", tone: "bad" });
  if (lapsed(issue, now)) tags.push({ word: "claim ran out", tone: "bad" });
  if (open && issue.priority === "NOW") tags.push(URGENT);
  if (issue.type === "REVIEW") tags.push({ word: "review", tone: "idle" });
  if (issue.type === "QUESTION") tags.push({ word: "question", tone: "idle" });
  if (open && p.kids.length > 0) {
    tags.push({ word: doneOf(p, all) + " of " + p.kids.length, tone: "idle" });
  }
  return tags;
}

function detailOf(p: Placed, now: number, texts: Texts = NO_TEXTS): TreeDetail {
  const { issue } = p;
  const facts: TreeFact[] = [];
  const add = (name: string, value: string) => {
    if (value) facts.push({ name, value });
  };
  const when = (v: unknown): string => (Number.isFinite(at(v)) ? away(at(v) - now) : "");
  const claim = obj(issue.claim);
  const close = obj(issue.close);
  const proof = obj(close.proof);
  const asked = obj(issue.asked);
  add("belongs to", p.above ?? "");
  add("choose from", list(issue.options).join(", "));
  add("owner", str(obj(issue.owner).name));
  add("asked by", [actorName(asked.by), when(asked.at)].filter(Boolean).join(", "));
  add("for", actorName({ person: asked.for }));
  add("urgency", str(issue.priority).toLowerCase());
  add("to read", textOf(obj(issue.offered), texts, "value"));
  if (issue.state === "CLAIMED") {
    add(lapsed(issue, now) ? "claim ran out" : "claim ends", when(claim.until));
  }
  add("not before", when(issue.not_before));
  add("reads", str(issue.subject));
  add("closed by", actorName(close.by));
  add(proof.kind === "ANSWER" ? "answer" : "proof", textOf(proof, texts, "value"));
  add("said", str(proof.where));
  const sections: TreeSection[] = [];
  const praxis = Object.values(obj(issue.praxis)).map(obj);
  const praxisNotes = praxis.map((x): TreeNote => ({
    head: [actorName(x.by), when(x.at)].filter(Boolean).join(", "),
    text: "On the evidence of " + textOf(obj(x.evidence), texts, "value"),
    nodes: list(x.made),
  }));
  if (praxisNotes.length > 0) sections.push({ title: "Broken up", notes: praxisNotes });
  const comments = Object.entries(obj(issue.comments)).map(([id, c]) => [id, obj(c)] as const);
  const said = comments.map(([id, c]): TreeNote => ({
    id,
    head: [actorName(c.by), when(c.at)].filter(Boolean).join(", "),
    text: textOf(c, texts),
  }));
  if (said.length > 0) sections.push({ title: "Comments", notes: said });
  const text = textOf(issue, texts);
  return { ...(text && { text }), facts, sections };
}

export function augustTree(
  root: string,
  read: ReadForm,
  now: number,
  opened: ReadonlySet<string> = new Set(),
  known?: ReadonlyMap<string, TreeItem>,
  max: number = TREE_NODES_MAX,
): Drawn {
  const all = new Map<string, Placed>();
  const homes = new Map<string, string>();
  let left = 0;
  const queue: { form: string; hung: string; parent: string | undefined; above: string[] }[] = [];

  const leaf = (id: string, parent: string | undefined, fault: string) => {
    const free = all.has(id) ? (parent ?? "") + ">" + id : id;
    if (!all.has(free)) all.set(free, { id: free, issue: { title: id }, parent, kids: [], fault });
    if (parent !== undefined) all.get(parent)?.kids.push(free);
  };
  const place = (issue: Obj, id: string, parent: string | undefined): boolean => {
    if (all.has(id)) {
      leaf(id, parent, "shown elsewhere");
      return false;
    }
    all.set(id, { id, issue, parent, kids: [], fault: undefined });
    if (parent !== undefined) all.get(parent)?.kids.push(id);
    return true;
  };

  queue.push({ form: root, hung: root, parent: undefined, above: [] });
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { form, hung, parent, above } = next;
    if (all.size >= max) {
      left += 1;
      continue;
    }
    if (!FORM_ID.test(form)) {
      leaf(hung, parent, "not a form id");
      continue;
    }
    if (above.includes(form)) {
      leaf(hung, parent, "in a ring");
      continue;
    }
    const got = read(form);
    if (got.look !== "ready") {
      leaf(hung, parent, FAULT[got.look]);
      continue;
    }
    const issue = obj(got.root.august);
    const id = str(issue.id);
    if (!id) {
      leaf(hung, parent, "not an issue");
      continue;
    }
    if (!place(issue, id, parent)) continue;
    homes.set(id, form);
    for (const [key, value] of Object.entries(obj(issue.children))) {
      const child = obj(value);
      if (child.moved === true) continue;
      const item = obj(child.item);
      if (child.item === undefined && typeof child.form === "string") {
        queue.push({ form: child.form, hung: key, parent: id, above: [...above, form] });
      } else if (all.size >= max) left += 1;
      else if (place(item, str(item.id) || key, id)) homes.set(str(item.id) || key, form);
    }
  }

  const order = (kids: readonly string[], want: readonly string[]) =>
    [...kids].sort((a, b) => want.indexOf(ownId(a)) - want.indexOf(ownId(b)));
  const drawn = drawing(all, now, (p) => homes.get(p.id) ?? "");
  const walk = (id: string) => {
    const p = all.get(id);
    if (!p) return;
    const before = p.fault === FAULT.loading ? known?.get(id) : undefined;
    if (before && before.parent === p.parent) drawn.nodes.push(before);
    else drawn.add(p);
    order(p.kids, Object.keys(obj(p.issue.children))).forEach(walk);
  };
  const top = all.keys().next();
  if (!top.done) walk(top.value);
  for (const id of opened) {
    const p = all.get(id);
    if (!p || p.fault) continue;
    const texts = longTexts(p.issue, read);
    drawn.ask(id, p.issue, homes.get(id) ?? "");
    drawn.details.set(id, (then) => detailOf(p, then, texts));
  }
  return drawn.done(left);
}

function drawing(all: ReadonlyMap<string, Placed>, now: number, formOf: (p: Placed) => string) {
  const works = new Map<string, Work>();
  const nodes: TreeItem[] = [];
  const details = new Map<string, (now: number) => TreeDetail>();
  const questions = new Map<string, Question>();
  let nextAt = Infinity;
  const add = (p: Placed, under = p.parent, who = "", plainTags = tagsOf(p, all, now)) => {
    const { id, issue } = p;
    const until = issue.state === "CLAIMED" ? at(obj(issue.claim).until) : NaN;
    for (const t of [until, at(issue.not_before)]) {
      if (t > now) nextAt = Math.min(nextAt, t);
    }
    const holder = who || (lapsed(issue, now) ? "" : actorName(obj(issue.claim).by));
    const after = list(issue.after).map(refId);
    const tags = p.fault ? [] : plainTags;
    nodes.push({
      id,
      title: str(issue.title) || "Untitled",
      state: p.fault ? { word: "not shown", tone: "off" } : standingOf(p, all, now),
      ...(under !== undefined && { parent: under }),
      ...(holder && { who: holder }),
      ...(tags.length > 0 && { tags }),
      ...(after.length > 0 && { after }),
      ...(p.fault ? { fault: p.fault } : { face: faceOf(p, all) }),
    });
    if (p.fault) return;
    details.set(id, (then) => detailOf(p, then));
    const form = formOf(p);
    if (!form) return;
    works.set(id, {
      ref: form + "#" + id,
      title: str(issue.title),
      closed: issue.state === "CLOSED",
      blocks: issue.blocks === true,
      broken: list(issue.broken),
      ...voicesOf(issue),
    });
  };
  const ask = (id: string, issue: Obj, form: string) => {
    if (issue.type !== "QUESTION" || issue.state === "CLOSED") return;
    const options = list(issue.options);
    questions.set(id, { issue: form + "#" + id, title: str(issue.title), options });
  };
  const done = (left: number): Drawn => ({ nodes, details, questions, works, left, nextAt });
  return { nodes, details, add, ask, done };
}

const issueIn = (root: Obj, id: string): Obj | undefined => {
  const own = obj(root.august);
  if (own.id === id) return own;
  const item = obj(obj(obj(own.children)[id]).item);
  return item.id === id ? item : undefined;
};

const URGENCY = ["NOW", "NEXT", "LATER"];

interface Entry {
  readonly value: Obj;
  readonly index: string;
}

interface Queue {
  readonly form: string;
  readonly name: string;
}

export const queueId = (form: string): string => "queue:" + form;

function headOf(queue: Queue, own: readonly Placed[]): TreeItem {
  const open = own.filter((p) => str(p.issue.state) !== "CLOSED");
  const urgent = open.filter((p) => p.issue.priority === "NOW").length;
  return {
    id: queueId(queue.form),
    title: queue.name,
    state: { word: open.length + " open", tone: open.length > 0 ? "idle" : "good" },
    ...(urgent > 0 && { tags: [{ word: urgent + " now", tone: "bad" }] }),
    face: { kind: "queue", open: open.length, now: urgent },
  };
}

export interface QueueAsk {
  readonly forms: readonly string[];
  readonly as: "plain" | "owners" | "questions";
}

export const INDEX_NAME = "august index ";

function onePerOwner(indexes: ReadonlyMap<string, Obj>, read: ReadForm): [string, Obj][] {
  const ownerOf = (index: Obj) => str(obj(index.owner).form);
  const all = [...indexes];
  return all.filter(([form, index]) => {
    const owner = ownerOf(index);
    const rivals = all.filter(([, other]) => ownerOf(other) === owner).map(([f]) => f);
    if (rivals.length < 2 || !FORM_ID.test(owner)) return true;
    const got = read(owner);
    const named = got.look === "ready" ? str(got.root["august-index"]) : "";
    return !rivals.includes(named) || named === form;
  });
}

interface Gathered {
  readonly all: ReadonlyMap<string, Placed>;
  readonly entries: ReadonlyMap<string, Entry>;
  readonly queues: ReadonlyMap<string, Queue>;
  readonly unread: readonly Placed[];
  readonly left: number;
}

function gather(asked: QueueAsk, read: ReadForm, max: number): Gathered {
  const entries = new Map<string, Entry>();
  const queues = new Map<string, Queue>();
  const unread: Placed[] = [];
  let left = 0;
  const miss = (id: string, fault: string, title = id) =>
    unread.push({ id, issue: { title }, parent: undefined, kids: [], fault });
  const indexOf = (form: string, from?: Obj): [string, Obj] | undefined => {
    if (!FORM_ID.test(form)) {
      miss(form, "not a form id");
      return undefined;
    }
    const got = read(form);
    const root = got.look === "ready" ? got.root : {};
    if (root.august_index !== undefined) return [form, obj(root.august_index)];
    const pointed = str(root["august-index"]);
    if (pointed && !from) return indexOf(pointed, root);
    const fault = got.look === "ready" ? "no queue here" : FAULT[got.look];
    miss(form, fault, (from && (str(from["role-name"]) || str(from.name))) || form);
    return undefined;
  };
  const indexes = new Map<string, Obj>();
  for (const form of asked.forms) {
    const found = indexOf(form);
    if (found) indexes.set(...found);
  }
  for (const [form, index] of onePerOwner(indexes, read)) {
    queues.set(form, { form, name: str(obj(index.owner).name) || form });
    for (const [id, value] of Object.entries(obj(index.issues))) {
      if (entries.has(id)) continue;
      if (entries.size + queues.size >= max) left += 1;
      else entries.set(id, { value: obj(value), index: form });
    }
  }
  return { all: placedFrom(entries, asked.as === "questions"), entries, queues, unread, left };
}

function placedFrom(entries: ReadonlyMap<string, Entry>, alone: boolean): Map<string, Placed> {
  const all = new Map<string, Placed>();
  for (const [id, { value: e }] of entries) {
    const up = refId(str(e.parent));
    const issue: Obj = {
      ...e,
      owner: {},
      asked: { at: e.asked_at },
      ...(e.holder !== undefined && { claim: { by: e.holder, until: e.until } }),
      ...(e.state === "CLOSED" && { close: { result: e.result } }),
    };
    const parent = entries.has(up) ? up : undefined;
    const above = alone ? str(entries.get(up)?.value.title) : "";
    all.set(id, { id, issue, parent, kids: [], fault: undefined, ...(above && { above }) });
  }
  for (const p of all.values()) if (p.parent !== undefined) all.get(p.parent)?.kids.push(p.id);
  return all;
}

const isOpen = (p: Placed): boolean => str(p.issue.state) !== "CLOSED";

const rankOf = (p: Placed): string =>
  [
    isOpen(p) ? 0 : 1,
    (URGENCY.indexOf(str(p.issue.priority)) + 4) % 4,
    str(obj(p.issue.asked).at),
  ].join(" ");

function sorted<T extends string | number>(list: Placed[], key: (p: Placed) => T): Placed[] {
  const keyed = list.map((p) => [key(p), p] as const);
  return keyed.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, p]) => p);
}

type Drawing = ReturnType<typeof drawing>;

function drawIssues(got: Gathered, drawn: Drawing, byOwner: boolean): void {
  const all = [...got.all.values()];
  const indexed = (p: Placed) => got.entries.get(p.id)?.index ?? "";
  const placeOf = (p: Placed): number =>
    list(got.entries.get(p.parent ?? "")?.value.children)
      .map(refId)
      .indexOf(p.id);
  const roots = sorted(
    all.filter((p) => p.parent === undefined),
    rankOf,
  );
  const kids = sorted(
    all.filter((p) => p.parent !== undefined),
    placeOf,
  );
  if (byOwner) {
    for (const form of new Set([...roots.map(indexed), ...got.queues.keys()])) {
      const queue = got.queues.get(form);
      if (queue)
        drawn.nodes.push(
          headOf(
            queue,
            all.filter((p) => indexed(p) === form),
          ),
        );
    }
  }
  for (const p of roots) drawn.add(p, byOwner ? queueId(indexed(p)) : undefined);
  for (const p of kids) drawn.add(p);
}

export function waitingIn(root: Readonly<Record<string, unknown>>): number {
  const issues = Object.values(obj(obj(root.august_index).issues)).map(obj);
  const waits = issues.filter((i) => i.type === "QUESTION" && i.state !== "CLOSED");
  return waits.filter((i) => i.state !== "REVIEW" && i.state !== "CLAIMED").length;
}

function drawQuestions(got: Gathered, drawn: Drawing): void {
  const asks = [...got.all.values()].filter((p) => p.issue.type === "QUESTION" && isOpen(p));
  const open = sorted(asks, rankOf);
  const askedOf = (p: Placed) => str(p.issue.answerer);
  const people = [...new Set(open.map(askedOf))];
  const branch = (name: string) => (people.length > 1 ? "person:" + name : undefined);
  for (const name of people) {
    const id = branch(name);
    if (id === undefined) continue;
    const count = open.filter((p) => askedOf(p) === name).length;
    const title = actorName({ person: name }) || "Nobody named";
    drawn.nodes.push({ id, title, state: { word: count + " open", tone: "waiting" } });
  }
  for (const p of open) {
    const owner = got.queues.get(got.entries.get(p.id)?.index ?? "")?.name;
    const tags = p.issue.priority === "NOW" ? [URGENT] : [];
    drawn.add({ ...p, parent: undefined }, branch(askedOf(p)), owner, tags);
  }
}

export function queueTree(
  asked: QueueAsk,
  read: ReadForm,
  now: number,
  opened: ReadonlySet<string> = new Set(),
  max: number = TREE_NODES_MAX,
): Drawn {
  const got = gather(asked, read, max);
  for (const id of opened) {
    const p = got.all.get(id);
    const form = p && read(str(p.issue.form));
    const whole = form?.look === "ready" ? issueIn(form.root, id) : undefined;
    if (p && whole && !p.issue.broken) p.issue = { ...whole, form: p.issue.form };
  }
  const drawn = drawing(got.all, now, (p) => str(p.issue.form));
  for (const p of got.unread) drawn.add(p);
  if (asked.as === "questions") drawQuestions(got, drawn);
  else drawIssues(got, drawn, asked.as === "owners");
  for (const id of opened) {
    const p = got.all.get(id);
    if (!p) continue;
    const form = read(str(p.issue.form));
    const whole = form.look === "ready" ? issueIn(form.root, id) : undefined;
    const why = form.look === "ready" ? "not in its form" : FAULT[form.look];
    const texts = whole ? longTexts(whole, read) : NO_TEXTS;
    if (whole) drawn.ask(id, whole, str(p.issue.form));
    drawn.details.set(id, (then) =>
      whole
        ? detailOf({ ...p, issue: whole }, then, texts)
        : { ...detailOf(p, then), text: "The text is " + why + "." },
    );
  }
  return drawn.done(got.left);
}

function homeNow(form: string, id: string, read: ReadForm): string {
  const been = new Set<string>();
  for (let at = form; !been.has(at); ) {
    been.add(at);
    const got = read(at);
    const pointer = got.look === "ready" ? obj(obj(obj(got.root.august).children)[id]) : {};
    const next = pointer.item === undefined ? str(pointer.form) : "";
    if (!FORM_ID.test(next)) return at;
    at = next;
  }
  return form;
}

export function withStrays(
  drawn: Drawn,
  homes: ReadonlyMap<string, string>,
  read: ReadForm,
  now: number,
  opened: ReadonlySet<string>,
): Drawn {
  const known = new Set(drawn.nodes.map((n) => n.id));
  let all = drawn;
  for (const id of opened) {
    const home = known.has(id) ? undefined : homes.get(id);
    const form = home && homeNow(home, id, read);
    const got = form && read(form);
    if (!got || got.look !== "ready" || !issueIn(got.root, id)) continue;
    const own = augustTree(form, read, now, opened);
    const up = refId(str(obj(got.root.august).parent));
    const nodes = own.nodes
      .filter((n) => !known.has(n.id))
      .map((n) => (n.parent === undefined && known.has(up) ? { ...n, parent: up } : n));
    for (const n of nodes) known.add(n.id);
    all = {
      ...all,
      nodes: [...all.nodes, ...nodes],
      details: new Map([...own.details, ...all.details]),
      questions: new Map([...(own.questions ?? []), ...(all.questions ?? [])]),
      works: new Map([...(own.works ?? []), ...(all.works ?? [])]),
      nextAt: Math.min(all.nextAt, own.nextAt),
    };
  }
  return all;
}
