import { failureOf, READ_WORD } from "./read-words";
import { isObject, type JsonObject } from "figaro-forms";
import { bare } from "./charter";
import type { FormRead, Read } from "./derive";
import { instant, text } from "zanni-react/jotai/lib/json";
import { entriesOf, safeHref, type Entry } from "./queue";


const FINISHED = new Set(["done", "cancelled"]);

export type AskKind = "pending" | "queue";

export interface KeelLink {
  readonly label: string;
  readonly href: string | undefined;
}

export interface Asker {
  readonly name: string;
  readonly form: string;
  readonly listed: boolean;
}

export interface BoardAsk {
  readonly id: string;
  readonly kind: AskKind;
  readonly form: string;
  readonly key: string;
  readonly title: string;
  readonly ask: string;
  readonly context: string;
  readonly asker: Asker;
  readonly claim: string;
  readonly pin: string;
  readonly state: string;
  readonly since: number | undefined;
  readonly approx: boolean;
  readonly links: readonly KeelLink[];
}

export interface Board {
  readonly asks: readonly BoardAsk[];
  readonly unread: readonly Unread[];
  readonly settled: boolean;
}

export interface Unread {
  readonly id: string;
  readonly why: string;
}

const UNREAD: Partial<Record<FormRead["phase"], string>> = {
  gone: READ_WORD.gone,
  failed: READ_WORD.failed,
  incompatible: READ_WORD.incompatible,
};

export function unreadWhy(form: FormRead): string | undefined {
  if (form.refusal !== undefined) {
    const { kind, reason } = form.refusal;
    return READ_WORD.refused + (reason || kind ? ": " + (reason || kind) : "");
  }
  if (form.phase === "failed" && form.error) {
    const failure = failureOf(form.error);
    if (failure === "refused") return READ_WORD.refused + ": " + form.error;
    if (failure === "gone") return READ_WORD.gone;
  }
  return UNREAD[form.phase];
}

export const KEEL_OWNER = "jack";
export const LOG_REPO = "captains-log-entries";
export const KEEL_REPOS = new Set([
  "approvals",
  "cheroot-config",
  "ebac",
  "figaro",
  "figaro-forms",
  "figla",
  "figscope",
  "hush",
  "keel",
  "kelliher-web",
  "kingdom",
  "paperd",
  "rou2",
  "spain-flake",
  "zanni",
]);
const BRANCH_PREFIXES = [
  "lane",
  "feat",
  "fix",
  "prep",
  "scratch",
  "design",
  "study",
  "integ",
  "zapador",
  "release",
];

const home = { person: "", keel: "" };
export const setHome = (said: Partial<typeof home>): void => void Object.assign(home, said);

export function homeIn(host: Element): string {
  const person = host.getAttribute("data-person") ?? "";
  setHome({ person, keel: host.getAttribute("data-keel") ?? "" });
  return person;
}

const inKeel = (repo: string, path: string): string | undefined =>
  home.keel ? home.keel.replace(/\/?$/, "/") + KEEL_OWNER + "-" + repo + path : undefined;

export const commitHref = (repo: string, sha: string): string | undefined =>
  inKeel(repo, "/diff/" + encodeURIComponent(sha));
export const branchHref = (repo: string, branch: string): string | undefined =>
  inKeel(repo, "/commits/" + encodeURIComponent(branch));
export const logHref = (path: string): string | undefined =>
  inKeel(LOG_REPO, "/blob/master/" + path.split("/").map(encodeURIComponent).join("/"));

export const askId = (kind: AskKind, form: string, key: string): string =>
  kind + ":" + bare(form) + ":" + key;

export const pinOf = (
  form: string,
  kind: AskKind,
  key: string,
  stored: string | readonly [string, string],
): string => JSON.stringify(["@" + bare(form), kind, key, stored]);

const URL_RE = /https?:\/\/[^\s<>"')\]]+/g;
const LOG_RE = /(?:~\/\.captains-log\/|(?<![\w/]))(20\d\d\/[01]\d\/[0-3]\d\/[\w.-]+\.md)\b/g;
const BRANCH_RE = new RegExp(
  "(?<![\\w/.-])((?:" + BRANCH_PREFIXES.join("|") + ")\\/[\\w./-]*[\\w-])",
  "g",
);
const SHA_RE = /(?<![\w/.@-])([0-9a-f]{40}|[0-9a-f]{7,12})(?![\w-])/g;
const WORD_RE = /[a-z][a-z0-9-]*[a-z0-9]/g;

function trimUrl(url: string): string {
  return url.replace(/[.,;:!?]+$/, "");
}

export const SCAN_CHARS = 8192;
export const LINKS_PER_ASK = 12;

const BREAK_RE = /\. |; |\n/g;

function lastAtOrBefore(sorted: readonly number[], at: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! <= at) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

function repoFinder(text: string, hint: string): (at: number) => string {
  const breaks = [...text.matchAll(BREAK_RE)].map((m) => m.index!);
  const repos = [...text.matchAll(WORD_RE)].filter((m) => KEEL_REPOS.has(m[0]));
  const ends = repos.map((m) => m.index! + m[0].length);
  return (at) => {
    const b = lastAtOrBefore(breaks, at);
    const start = b < 0 ? 0 : breaks[b]!;
    const w = lastAtOrBefore(ends, at);
    return w >= 0 && repos[w]!.index! >= start ? repos[w]![0] : hint;
  };
}

export const repoIn = (key: string): string =>
  key.split(/[-_.]/).find((w) => KEEL_REPOS.has(w)) ?? "";

const looksLikeSha = (s: string): boolean => /\d/.test(s) && /[a-f]/.test(s);

export type IsId = (hex: string) => boolean;

const noIds: IsId = () => false;

const idList = (known: Iterable<string>): string[] =>
  [...new Set([...known].map(bare).filter((id) => id.length >= 7))].sort();

const isIdIn =
  (ids: readonly string[]): IsId =>
  (hex) =>
    ids.some((id) => id.startsWith(hex));

export const idsOf = (known: Iterable<string>): IsId => isIdIn(idList(known));

export function linksIn(
  full: string,
  repoHint = "",
  isId: IsId = noIds,
  cap = LINKS_PER_ASK,
): KeelLink[] {
  const text = full.slice(0, SCAN_CHARS);
  const out: KeelLink[] = [];
  const seen = new Set<string>();
  const push = (label: string, href: string | undefined) => {
    const key = href ?? "text:" + label;
    if (out.length >= cap || seen.has(key)) return;
    seen.add(key);
    out.push({ label, href });
  };
  const rest = text.replace(URL_RE, (url) => {
    const safe = safeHref(trimUrl(url));
    if (safe) push(trimUrl(url), safe);
    return " ".repeat(url.length);
  });
  for (const m of rest.matchAll(LOG_RE)) {
    if (out.length >= cap) return out;
    push(m[1]!, logHref(m[1]!));
  }
  const repoBefore = repoFinder(rest, repoHint);
  for (const m of rest.matchAll(BRANCH_RE)) {
    if (out.length >= cap) return out;
    const repo = repoBefore(m.index!);
    push(m[1]!, repo ? branchHref(repo, m[1]!) : undefined);
  }
  for (const m of rest.matchAll(SHA_RE)) {
    if (out.length >= cap) return out;
    if (!looksLikeSha(m[1]!) || isId(m[1]!)) continue;
    const repo = repoBefore(m.index!);
    push(m[1]!, repo ? commitHref(repo, m[1]!) : undefined);
  }
  return out;
}

export class LinkMemo {
  private ids = "";
  private last = new Map<string, KeelLink[]>();
  private next = new Map<string, KeelLink[]>();

  begin(ids: string): void {
    if (ids !== this.ids) this.last.clear();
    else this.last = this.next;
    this.ids = ids;
    this.next = new Map();
  }

  links(text: string, hint: string, isId: IsId): KeelLink[] {
    const key = hint + "\0" + text;
    const links = this.last.get(key) ?? this.next.get(key) ?? linksIn(text, hint, isId);
    this.next.set(key, links);
    return links;
  }
}

const ISO_RE = /\b(20\d\d)-([01]\d)-([0-3]\d)(?:T(\d\d):(\d\d)(?::(\d\d))?(Z|[+-]\d\d:?\d\d)?)?/g;
const SHORT_DATE = /(?<![\d-])(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?![\d-])/;
const SHORT_TIME = /(?:\s*~?\s*([01]\d|2[0-3]):([0-5x])([0-9x])?)?/;
const SHORT_RE = new RegExp(SHORT_DATE.source + SHORT_TIME.source, "g");

function digit(c: string | undefined): number {
  return c === undefined || c === "x" ? 0 : Number(c);
}

const DAY = 86_400_000;
const FOLD_AFTER = 300 * DAY;
const TIME_UNITS = "min(?:ute)?s?|h|hrs?|hours?|days?|d|weeks?|wks?|months?|ms|s|secs?|seconds?";
const OTHER_UNITS = "[kmgt]i?b|px|%|items?|lanes?|forms?|arias?";
const UNIT_AFTER = new RegExp("^\\s*(?:" + TIME_UNITS + "|" + OTHER_UNITS + ")\\b", "i");
const AHEAD_WORDS =
  "by|before|until|till|due|deadline|after|ends?|expires?|ttl|on or before|no later than";
const AHEAD_BEFORE = new RegExp("\\b(?:" + AHEAD_WORDS + ")[\\s:]*$", "i");
const PAST_BEFORE = /\b(?:asked|since|from|raised|opened|filed|posted|sent|started)[\s:]*$/i;

function shortDate(
  t: number,
  past: boolean,
  now: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): number | undefined {
  if (t <= now + DAY) return t;
  if (past || t - now > FOLD_AFTER) {
    return new Date(new Date(now).getFullYear() - 1, month, day, hour, minute).getTime();
  }
  return undefined;
}

export function datesIn(text: string, now: number): number[] {
  const out: number[] = [];
  let rest = text;
  const before = (at: number): string => text.slice(Math.max(0, at - 24), at);
  for (const m of text.matchAll(ISO_RE)) {
    rest = rest.replace(m[0], " ".repeat(m[0].length));
    if (AHEAD_BEFORE.test(before(m.index!))) continue;
    const t = m[4]
      ? Date.parse(m[0])
      : new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    if (!Number.isNaN(t) && t <= now + DAY) out.push(t);
  }
  const year = new Date(now).getFullYear();
  for (const m of rest.matchAll(SHORT_RE)) {
    const at = m.index!;
    if (UNIT_AFTER.test(rest.slice(at + m[0].length)) || AHEAD_BEFORE.test(before(at))) continue;
    const month = Number(m[1]) - 1;
    const day = Number(m[2]);
    const hour = m[3] ? Number(m[3]) : 0;
    const minute = m[3] ? digit(m[4]) * 10 + digit(m[5]) : 0;
    const t = shortDate(
      new Date(year, month, day, hour, minute).getTime(),
      PAST_BEFORE.test(before(at)),
      now,
      month,
      day,
      hour,
      minute,
    );
    if (t !== undefined) out.push(t);
  }
  return out;
}

export function firstSentence(text: string): string {
  const m = /^(.+?[.?!])(\s|$)/s.exec(text.trim());
  return (m ? m[1]! : text).trim();
}

const humanKey = (key: string): string => key.replace(/[-_.]+/g, " ").trim();

function askerOf(read: Read): Asker {
  const root = read.form.root;
  const name =
    read.role?.name ||
    read.queue?.name ||
    text(root["role-name"]) ||
    text(root.title) ||
    text(root.name);
  return { name, form: read.id, listed: read.listed };
}

const claimOf = (claim: string, asker: Asker): string =>
  claim && claim !== asker.name ? claim : "";

interface Scan {
  readonly now: number;
  readonly isId: IsId;
  readonly memo: LinkMemo;
}

function pendingOf(read: Read, { now, isId, memo }: Scan): BoardAsk[] {
  const comms = read.form.root.comms;
  const pending = isObject(comms) ? comms.pending : undefined;
  if (!isObject(pending)) return [];
  const asker = askerOf(read);
  return Object.keys(pending).flatMap((key) => {
    const raw = pending[key];
    const body = typeof raw === "string" ? raw : isObject(raw) ? text(raw.text) : "";
    if (!body) return [];
    const scan = body.slice(0, SCAN_CHARS);
    const at = isObject(raw) ? instant(text(raw.at)) : undefined;
    const dates = at === undefined ? datesIn(scan, now) : [];
    const since = at ?? (dates.length ? Math.min(...dates) : undefined);
    return [
      {
        id: askId("pending", read.id, key),
        kind: "pending" as const,
        form: read.id,
        key,
        title: humanKey(key),
        ask: firstSentence(scan),
        context: body,
        asker,
        claim: claimOf(isObject(raw) ? text(raw.seat) : "", asker),
        pin: pinOf(read.id, "pending", key, body),
        state: "pending",
        since,
        approx: at === undefined && since !== undefined,
        links: memo.links(scan, repoIn(key), isId),
      },
    ];
  });
}

function entryLinks(e: Entry, words: string, { isId, memo }: Scan): KeelLink[] {
  const out: KeelLink[] = [];
  const seen = new Set<string>();
  const push = (l: KeelLink) => {
    const key = l.href ?? "text:" + l.label;
    if (out.length >= LINKS_PER_ASK || seen.has(key)) return;
    seen.add(key);
    out.push(l);
  };
  if (e.branch) push({ label: e.branch, href: e.repo ? branchHref(e.repo, e.branch) : undefined });
  for (const c of e.commits) push({ label: c, href: e.repo ? commitHref(e.repo, c) : undefined });
  for (const l of e.links) push({ label: l, href: safeHref(l) });
  if (e.body) push({ label: e.body.uri, href: safeHref(e.body.uri) });
  for (const l of memo.links(words.slice(0, SCAN_CHARS), e.repo, isId)) push(l);
  return out;
}

export const askGone = (board: Board, open: string | undefined): boolean =>
  open !== undefined && board.settled && !board.asks.some((a) => a.id === open);

const extraText = (e: Entry, key: string): string => text(e.extra.find(([k]) => k === key)?.[1]);

function queueAsksOf(read: Read, scan: Scan): BoardAsk[] {
  if (!read.queue) return [];
  const queue = read.queue;
  const asker = askerOf(read);
  return entriesOf(read.form.root as JsonObject)
    .filter((e) => home.person && e.attention === home.person && !FINISHED.has(e.state))
    .map((e) => {
      const blocked = extraText(e, "blocked_on");
      const stored = extraText(e, "detail");
      const detail = stored || e.amendments.at(-1)?.note || "";
      return {
        id: askId("queue", queue.id, e.id),
        kind: "queue" as const,
        form: queue.id,
        key: e.id,
        title: e.title || e.id,
        ask: (blocked || firstSentence(detail.slice(0, SCAN_CHARS))).slice(0, SCAN_CHARS),
        context: detail,
        asker,
        claim: claimOf(e.claimedBy?.role || e.owner || e.requestedBy?.role || "", asker),
        pin: pinOf(queue.id, "queue", e.id, [blocked, stored]),
        state: e.state,
        since: instant(e.stateAt),
        approx: false,
        links: entryLinks(e, blocked + "\n" + detail, scan),
      };
    });
}

function byAge(a: BoardAsk, b: BoardAsk): number {
  const ta = a.since ?? Infinity;
  const tb = b.since ?? Infinity;
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function boardOf(
  reads: readonly Read[],
  now: number,
  known: Iterable<string> = [],
  memo = new LinkMemo(),
): Board {
  const ids = idList([...known, ...reads.flatMap((r) => [r.id, r.role?.target ?? ""])]);
  memo.begin(ids.join(","));
  const scan: Scan = { now, isId: isIdIn(ids), memo };
  const asks: BoardAsk[] = [];
  const unread: Unread[] = [];
  let settled = true;
  for (const r of reads) {
    const why = unreadWhy(r.form);
    if (why !== undefined) {
      unread.push({ id: r.id, why });
      continue;
    }
    if (r.form.phase === "loading") {
      settled = false;
      continue;
    }
    if (r.form.phase !== "ready") continue;
    asks.push(...pendingOf(r, scan), ...queueAsksOf(r, scan));
  }
  return { asks: asks.sort(byAge), unread, settled };
}

export type AgeTone = "fresh" | "day" | "days" | "weeks" | "unknown";

const HOUR = 3_600_000;

export function ageTone(since: number | undefined, now: number): AgeTone {
  if (since === undefined) return "unknown";
  const ms = now - since;
  if (ms < 12 * HOUR) return "fresh";
  if (ms < 48 * HOUR) return "day";
  if (ms < 7 * 24 * HOUR) return "days";
  return "weeks";
}

export function ageLabel(since: number | undefined, now: number): string {
  if (since === undefined) return "?";
  const ms = Math.max(0, now - since);
  if (ms < HOUR) return Math.max(1, Math.floor(ms / 60_000)) + "m";
  if (ms < 48 * HOUR) return Math.floor(ms / HOUR) + "h";
  return Math.floor(ms / (24 * HOUR)) + "d";
}

export interface BoardRoute {
  readonly open: string | undefined;
}

export function parseBoardRoute(hash: string): BoardRoute | undefined {
  const m = /^#\/asks(?:\/([^?]*))?(?:\?.*)?$/.exec(hash);
  if (!m) return undefined;
  if (!m[1]) return { open: undefined };
  try {
    return { open: decodeURIComponent(m[1]) };
  } catch {
    return { open: undefined };
  }
}

export const boardHash = (open?: string): string =>
  "#/asks" + (open ? "/" + encodeURIComponent(open) : "");
