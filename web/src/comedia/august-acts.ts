import {
  applyRoot,
  getAt,
  isObject,
  type JsonObject,
  type Json,
  type Patch,
  type Path,
} from "figaro-forms";

import { actorName } from "../order/august";

type Obj = Readonly<Record<string, unknown>>;

const obj = (v: unknown): Obj => (isObject(v as Json) ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export type ActName =
  | "comment"
  | "claim"
  | "give up"
  | "to be read"
  | "send back"
  | "pass"
  | "done"
  | "end undone"
  | "reopen";

export interface Inputs {
  readonly text: string;
  readonly proof: "COMMIT" | "LOG" | "PAGE";
  readonly result: "WONT_DO" | "OBSOLETE" | "SUPERSEDED";
  readonly verdict: "PASS" | "CHANGES";
  readonly by: string;
}

export interface Act {
  readonly name: ActName;
  readonly go: string;
  readonly says: string;
  readonly asks: readonly (keyof Inputs)[];
  readonly label?: string;
}

const HOURS = 24;
const HOUR_MS = 3_600_000;
const TEXT_MAX = 1024;
const INLINE_MAX = 2048;
const INLINE_ALL_MAX = 16_384;
const ISSUE_MAX = 65_536;
const REF = /^@[0-9a-f]{8,32}#[0-9a-f]{12}$/;

const ACTS: Record<ActName, Act> = {
  comment: { name: "comment", go: "Add comment", says: "", asks: ["text"], label: "Your comment" },
  claim: { name: "claim", go: "Claim it", says: "You hold it for a day.", asks: [] },
  "give up": {
    name: "give up",
    go: "Give it up",
    says: "It is new again, for anyone to take.",
    asks: [],
  },
  "to be read": {
    name: "to be read",
    go: "Give it to be read",
    says: "The work is done. What is there to read?",
    asks: ["proof", "text"],
    label: "The commit, the log or the page",
  },
  "send back": {
    name: "send back",
    go: "Send it back",
    says: "Its holder has it for another day.",
    asks: ["text"],
    label: "Why",
  },
  pass: {
    name: "pass",
    go: "Pass it",
    says: "It is read and right. This closes it as done.",
    asks: [],
  },
  done: {
    name: "done",
    go: "Close as done",
    says: "What shows that it is done?",
    asks: ["proof", "text"],
    label: "The commit, the log or the page",
  },
  "end undone": {
    name: "end undone",
    go: "End it",
    says: "It is closed without being done.",
    asks: ["result", "text"],
    label: "Why",
  },
  reopen: {
    name: "reopen",
    go: "Open it again",
    says: "It is new again.",
    asks: ["text"],
    label: "Why",
  },
};

export const actNamed = (name: string | undefined): Act | undefined =>
  name !== undefined && Object.hasOwn(ACTS, name) ? ACTS[name as ActName] : undefined;

const STANDS: Record<string, string> = {
  NEW: "Made new again",
  CLAIMED: "Claimed",
  REVIEW: "Given to be read",
  CLOSED: "Closed",
};

export function standsBy(issue: Obj): string {
  const by = obj(issue.state === "CLOSED" ? issue.close : issue.claim).by;
  const who = issue.state === "NEW" ? "" : actorName(by);
  return (STANDS[str(issue.state)] ?? "Changed") + (who && " by " + who) + " meanwhile";
}

const lapsed = (issue: Obj, now: number): boolean =>
  !(Date.parse(str(obj(issue.claim).until)) > now);

export function actsOn(issue: Obj, now: number): Act[] {
  const names = ((): ActName[] => {
    const work = issue.type === "WORK";
    const question = issue.type === "QUESTION";
    switch (issue.state) {
      case "NEW":
        return ["claim", "end undone"];
      case "CLAIMED": {
        const again: ActName[] = lapsed(issue, now) ? ["claim"] : [];
        const ready: ActName[] = work ? ["to be read", "done"] : question ? [] : ["done"];
        return [...again, ...ready, "give up", "end undone"];
      }
      case "REVIEW":
        return ["pass", "send back", "give up", "end undone"];
      case "CLOSED":
        return ["reopen"];
      default:
        return [];
    }
  })();
  return (["comment", ...names] as ActName[]).map((name) => {
    const act = ACTS[name];
    const read = name === "done" && issue.type === "REVIEW";
    return read ? { ...act, asks: ["verdict", ...act.asks] } : act;
  });
}

const bytes = (v: unknown): number =>
  new TextEncoder().encode(typeof v === "string" ? v : JSON.stringify(v)).length;

export interface Kid {
  readonly type: string;
  readonly state: string;
  readonly verdict: string;
  readonly asked: string;
}

export const kidOf = (issue: Obj): Kid => ({
  type: str(issue.type),
  state: str(issue.state),
  verdict: str(issue.verdict),
  asked: str(obj(issue.asked).at),
});

export function kidsOf(issue: Obj): { readonly inline: Kid[]; readonly forms: string[] } {
  const all = Object.values(obj(issue.children)).map(obj);
  return {
    inline: all.filter((c) => c.item !== undefined).map((c) => kidOf(obj(c.item))),
    forms: all
      .filter((c) => c.moved !== true && typeof c.form === "string")
      .map((c) => str(c.form)),
  };
}

const CLOSING: readonly ActName[] = ["pass", "done", "end undone"];

export const closes = (name: ActName): boolean => CLOSING.includes(name);

export interface Around {
  readonly now: number;
  readonly kids: readonly Kid[];
  readonly waitsFor: readonly string[];
}

export function hinders(issue: Obj, act: Act, given: Inputs, around: Around): string {
  const text = given.text.trim();
  if (act.asks.includes("text") && !text) return "Write a word first.";
  const long = bytes(text) - TEXT_MAX;
  if (long > 0) return "This is " + long + " bytes too long: August takes " + TEXT_MAX + " here.";
  if (act.name === "end undone" && given.result === "SUPERSEDED" && !REF.test(given.by.trim())) {
    return "Name the issue that takes its place, as @form#id.";
  }
  if (act.name === "claim") {
    if (Date.parse(str(issue.not_before)) > around.now)
      return "It is not to be claimed before its time.";
    if (around.waitsFor.length > 0) return "It waits for: " + around.waitsFor.join(", ") + ".";
  }
  if (!closes(act.name)) return "";
  if (around.kids.some((k) => k.state !== "CLOSED")) return "One of its children is still open.";
  const reads = around.kids.filter((k) => k.type === "REVIEW" && k.verdict);
  const newest = reads.sort((a, b) => (a.asked < b.asked ? -1 : 1)).at(-1);
  if (act.name !== "end undone" && issue.type === "WORK" && newest?.verdict === "CHANGES") {
    return "Its newest review asks for changes.";
  }
  return "";
}

interface Change {
  readonly set: Record<string, unknown>;
  readonly drop: readonly string[];
}

const utc = (ms: number): string => new Date(ms).toISOString().slice(0, 19) + "Z";

function changeOf(
  issue: Obj,
  act: ActName,
  given: Inputs,
  me: Obj,
  now: number,
  id: string,
): Change {
  const until = utc(now + HOURS * HOUR_MS);
  const text = given.text.trim();
  const said = { ...obj(issue.comments), [id]: { by: me, at: utc(now), text } };
  const closed = (more: object) => ({ state: "CLOSED", close: { by: me, ...more } });
  switch (act) {
    case "comment":
      return { set: { comments: said }, drop: [] };
    case "claim":
      return { set: { state: "CLAIMED", claim: { by: me, until } }, drop: [] };
    case "give up":
      return { set: { state: "NEW" }, drop: ["claim", "offered"] };
    case "to be read":
      return { set: { state: "REVIEW", offered: { kind: given.proof, value: text } }, drop: [] };
    case "send back": {
      const claim = { ...obj(issue.claim), until };
      return { set: { state: "CLAIMED", claim, comments: said }, drop: ["offered"] };
    }
    case "pass": {
      const by = obj(issue.claim).by;
      const set = closed({
        result: "DONE",
        proof: issue.offered,
        ...(by !== undefined && { work_by: by }),
      });
      return { set, drop: ["claim", "offered"] };
    }
    case "done": {
      const set = closed({ result: "DONE", proof: { kind: given.proof, value: text } });
      return {
        set: { ...set, ...(issue.type === "REVIEW" && { verdict: given.verdict }) },
        drop: ["claim"],
      };
    }
    case "end undone": {
      const by = given.result === "SUPERSEDED" && { superseded_by: given.by.trim() };
      const proof = { kind: "REASON", value: text };
      return { set: closed({ result: given.result, proof, ...by }), drop: ["claim", "offered"] };
    }
    case "reopen":
      return { set: { state: "NEW", comments: said }, drop: ["close", "verdict"] };
  }
}

function between(was: unknown, now: unknown): Patch {
  if (!isObject(was as Json) || !isObject(now as Json)) {
    return { scalar: { Before: (was ?? null) as Json, After: now as Json } };
  }
  const Set: Record<string, Json> = {};
  const Update: Record<string, Patch> = {};
  const gone = Object.entries(was as Obj).filter(([k]) => !Object.hasOwn(now as Obj, k));
  for (const [k, v] of Object.entries(now as Obj)) {
    const old = (was as Obj)[k];
    if (old === undefined) Set[k] = v as Json;
    else if (JSON.stringify(old) !== JSON.stringify(v)) Update[k] = between(old, v);
  }
  return {
    object: {
      ...(Object.keys(Set).length > 0 && { Set }),
      ...(Object.keys(Update).length > 0 && { Update }),
      ...(gone.length > 0 && { Delete: Object.fromEntries(gone) as JsonObject }),
    },
  };
}

export interface Written {
  readonly patch: Patch;
  readonly tooLong: string;
}

export function writeAct(
  root: JsonObject,
  at: Path,
  act: ActName,
  given: Inputs,
  me: Obj,
  now: number,
  id: string,
): Written {
  const issue = obj(getAt(root, at));
  const { set, drop } = changeOf(issue, act, given, me, now, id);
  const { object = {} } = between(issue, { ...issue, ...set });
  const gone = drop.filter((k) => issue[k] !== undefined).map((k) => [k, issue[k]] as const);
  const own: Patch = {
    object: {
      ...object,
      ...(gone.length > 0 && { Delete: Object.fromEntries(gone) as JsonObject }),
    },
  };
  const patch = at.reduceRight<Patch>(
    (inner, key) => ({ object: { Update: { [key]: inner } } }),
    own,
  );
  return { patch, tooLong: overLimit(applyRoot(patch, root), at) };
}

function overLimit(root: JsonObject, at: Path): string {
  const said = "With this the issue outgrows what August takes. The august command can make room.";
  if (bytes(root.august) > ISSUE_MAX) return said;
  if (at.length < 2) return "";
  if (bytes(getAt(root, at)) > INLINE_MAX) return said;
  const items = Object.values(obj(getAt(root, at.slice(0, -2)))).map((c) => obj(c).item);
  const all = items.reduce<number>((sum, item) => sum + (item === undefined ? 0 : bytes(item)), 0);
  return all > INLINE_ALL_MAX ? said : "";
}

export function newId(): string {
  const six = crypto.getRandomValues(new Uint8Array(6));
  return [...six].map((b) => b.toString(16).padStart(2, "0")).join("");
}
