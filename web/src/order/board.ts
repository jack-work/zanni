import { isObject, type JsonObject } from "figaro-forms";
import { bare } from "./charter";
import type { Read } from "./derive";
import { instant, text } from "zanni-react/jotai/lib/json";
import { entriesOf, safeHref, type Entry } from "./queue";

export const BOSS = "gluck";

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
  readonly unread: readonly string[];
  readonly settled: boolean;
}

export const KEEL = "https://keel.kelliher.info/_keel/";
export const KEEL_OWNER = "jack";
export const LOG_REPO = "captains-log-entries";
export const KEEL_REPOS = new Set(["approvals", "cheroot-config", "ebac", "figaro", "figaro-forms", "figla", "figscope", "hush", "keel", "kelliher-web", "kingdom", "paperd", "rou2", "spain-flake", "zanni"]);
const BRANCH_PREFIXES = ["lane", "feat", "fix", "prep", "scratch", "design", "study", "integ", "zapador", "release"];

const keelRepo = (repo: string): string => KEEL + KEEL_OWNER + "-" + repo;

export const commitHref = (repo: string, sha: string): string => keelRepo(repo) + "/diff/" + encodeURIComponent(sha);
export const branchHref = (repo: string, branch: string): string => keelRepo(repo) + "/commits/" + encodeURIComponent(branch);
export const logHref = (path: string): string => keelRepo(LOG_REPO) + "/blob/master/" + path.split("/").map(encodeURIComponent).join("/");

export const askId = (kind: AskKind, form: string, key: string): string => kind + ":" + bare(form) + ":" + key;

export const pinOf = (form: string, kind: AskKind, key: string, stored: string | readonly [string, string]): string => JSON.stringify(["@" + bare(form), kind, key, stored]);

const URL_RE = /https?:\/\/[^\s<>"')\]]+/g;
const LOG_RE = /(?:~\/\.captains-log\/|(?<![\w/]))(20\d\d\/[01]\d\/[0-3]\d\/[\w.-]+\.md)\b/g;
const BRANCH_RE = new RegExp("(?<![\\w/.-])((?:" + BRANCH_PREFIXES.join("|") + ")\\/[\\w./-]*[\\w-])", "g");
const SHA_RE = /(?<![\w/.@-])([0-9a-f]{40}|[0-9a-f]{7,12})(?![\w-])/g;
const WORD_RE = /[a-z][a-z0-9-]*[a-z0-9]/g;

function trimUrl(url: string): string {
  return url.replace(/[.,;:!?]+$/, "");
}

function repoBefore(text: string, at: number, hint: string): string {
  const start = Math.max(text.lastIndexOf(". ", at), text.lastIndexOf("; ", at), text.lastIndexOf("\n", at), 0);
  let found = "";
  for (const m of text.slice(start, at).matchAll(WORD_RE)) if (KEEL_REPOS.has(m[0])) found = m[0];
  return found || hint;
}

export const repoIn = (key: string): string => key.split(/[-_.]/).find((w) => KEEL_REPOS.has(w)) ?? "";

const looksLikeSha = (s: string): boolean => /\d/.test(s) && /[a-f]/.test(s);

export type IsId = (hex: string) => boolean;

const noIds: IsId = () => false;

export function idsOf(known: Iterable<string>): IsId {
  const ids = [...new Set([...known].map(bare).filter((id) => id.length >= 7))];
  return (hex) => ids.some((id) => id.startsWith(hex));
}

export function linksIn(text: string, repoHint = "", isId: IsId = noIds): KeelLink[] {
  const out: KeelLink[] = [];
  const seen = new Set<string>();
  const push = (label: string, href: string | undefined) => {
    const key = href ?? "text:" + label;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ label, href });
  };
  let rest = text;
  for (const m of text.matchAll(URL_RE)) {
    const url = trimUrl(m[0]);
    const safe = safeHref(url);
    if (safe) push(url, safe);
    rest = rest.replace(m[0], " ".repeat(m[0].length));
  }
  for (const m of rest.matchAll(LOG_RE)) push(m[1]!, logHref(m[1]!));
  for (const m of rest.matchAll(BRANCH_RE)) {
    const repo = repoBefore(rest, m.index!, repoHint);
    push(m[1]!, repo ? branchHref(repo, m[1]!) : undefined);
  }
  for (const m of rest.matchAll(SHA_RE)) {
    if (!looksLikeSha(m[1]!) || isId(m[1]!)) continue;
    const repo = repoBefore(rest, m.index!, repoHint);
    push(m[1]!, repo ? commitHref(repo, m[1]!) : undefined);
  }
  return out;
}

const ISO_RE = /\b(20\d\d)-([01]\d)-([0-3]\d)(?:T(\d\d):(\d\d)(?::(\d\d))?(Z|[+-]\d\d:?\d\d)?)?/g;
const SHORT_RE = /(?<![\d-])(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?![\d-])(?:\s*~?\s*([01]\d|2[0-3]):([0-5x])([0-9x])?)?/g;

function digit(c: string | undefined): number {
  return c === undefined || c === "x" ? 0 : Number(c);
}

const DAY = 86_400_000;
const FOLD_AFTER = 300 * DAY;
const UNIT_AFTER = /^\s*(?:min(?:ute)?s?|h|hrs?|hours?|days?|d|weeks?|wks?|months?|ms|s|secs?|seconds?|[kmgt]i?b|px|%|items?|lanes?|forms?|arias?)\b/i;
const AHEAD_BEFORE = /\b(?:by|before|until|till|due|deadline|after|ends?|expires?|ttl|on or before|no later than)[\s:]*$/i;
const PAST_BEFORE = /\b(?:asked|since|from|raised|opened|filed|posted|sent|started)[\s:]*$/i;

function shortDate(t: number, past: boolean, now: number, month: number, day: number, hour: number, minute: number): number | undefined {
  if (t <= now + DAY) return t;
  if (past || t - now > FOLD_AFTER) return new Date(new Date(now).getFullYear() - 1, month, day, hour, minute).getTime();
  return undefined;
}

export function datesIn(text: string, now: number): number[] {
  const out: number[] = [];
  let rest = text;
  const before = (at: number): string => text.slice(Math.max(0, at - 24), at);
  for (const m of text.matchAll(ISO_RE)) {
    rest = rest.replace(m[0], " ".repeat(m[0].length));
    if (AHEAD_BEFORE.test(before(m.index!))) continue;
    const t = m[4] ? Date.parse(m[0]) : new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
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
    const t = shortDate(new Date(year, month, day, hour, minute).getTime(), PAST_BEFORE.test(before(at)), now, month, day, hour, minute);
    if (t !== undefined) out.push(t);
  }
  return out;
}

export function firstSentence(text: string): string {
  const m = /^(.+?[.?!])(\s|$)/s.exec(text.trim());
  return (m ? m[1]! : text).trim();
}

const humanKey = (key: string): string => key.replace(/[-_.]+/g, " ").trim();

export function askerOf(read: Read): Asker {
  const root = read.form.root;
  const name = read.role?.name || read.queue?.name || text(root["role-name"]) || text(root.title) || text(root.name);
  return { name, form: read.id, listed: read.listed };
}

const claimOf = (claim: string, asker: Asker): string => (claim && claim !== asker.name ? claim : "");

function pendingOf(read: Read, now: number, isId: IsId): BoardAsk[] {
  const comms = read.form.root.comms;
  const pending = isObject(comms) ? comms.pending : undefined;
  if (!isObject(pending)) return [];
  const asker = askerOf(read);
  return Object.keys(pending).flatMap((key) => {
    const raw = pending[key];
    const body = typeof raw === "string" ? raw : isObject(raw) ? text(raw.text) : "";
    if (!body) return [];
    const at = isObject(raw) ? instant(text(raw.at)) : undefined;
    const dates = at === undefined ? datesIn(body, now) : [];
    const since = at ?? (dates.length ? Math.min(...dates) : undefined);
    return [
      {
        id: askId("pending", read.id, key),
        kind: "pending" as const,
        form: read.id,
        key,
        title: humanKey(key),
        ask: firstSentence(body),
        context: body,
        asker,
        claim: claimOf(isObject(raw) ? text(raw.seat) : "", asker),
        pin: pinOf(read.id, "pending", key, body),
        state: "pending",
        since,
        approx: at === undefined && since !== undefined,
        links: linksIn(body, repoIn(key), isId),
      },
    ];
  });
}

function entryLinks(e: Entry, words: string, isId: IsId): KeelLink[] {
  const out: KeelLink[] = [];
  const seen = new Set<string>();
  const push = (l: KeelLink) => {
    const key = l.href ?? "text:" + l.label;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(l);
  };
  if (e.branch) push({ label: e.branch, href: e.repo ? branchHref(e.repo, e.branch) : undefined });
  for (const c of e.commits) push({ label: c, href: e.repo ? commitHref(e.repo, c) : undefined });
  for (const l of e.links) push({ label: l, href: safeHref(l) });
  if (e.body) push({ label: e.body.uri, href: safeHref(e.body.uri) });
  for (const l of linksIn(words, e.repo, isId)) push(l);
  return out;
}

export const askGone = (board: Board, open: string | undefined): boolean => open !== undefined && board.settled && !board.asks.some((a) => a.id === open);

const extraText = (e: Entry, key: string): string => text(e.extra.find(([k]) => k === key)?.[1]);

function queueAsksOf(read: Read, isId: IsId): BoardAsk[] {
  if (!read.queue) return [];
  const queue = read.queue;
  const asker = askerOf(read);
  return entriesOf(read.form.root as JsonObject)
    .filter((e) => e.attention === BOSS && !FINISHED.has(e.state))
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
        ask: blocked || firstSentence(detail),
        context: detail,
        asker,
        claim: claimOf(e.claimedBy?.role || e.owner || e.requestedBy?.role || "", asker),
        pin: pinOf(queue.id, "queue", e.id, [blocked, stored]),
        state: e.state,
        since: instant(e.stateAt),
        approx: false,
        links: entryLinks(e, blocked + "\n" + detail, isId),
      };
    });
}

export function byAge(a: BoardAsk, b: BoardAsk): number {
  const ta = a.since ?? Infinity;
  const tb = b.since ?? Infinity;
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function boardOf(reads: readonly Read[], now: number, known: Iterable<string> = []): Board {
  const isId = idsOf([...known, ...reads.flatMap((r) => [r.id, r.role?.target ?? ""])]);
  const asks: BoardAsk[] = [];
  const unread: string[] = [];
  let settled = true;
  for (const r of reads) {
    if (r.form.refusal !== undefined || r.form.phase === "gone") {
      unread.push(r.id);
      continue;
    }
    if (r.form.phase === "loading") {
      settled = false;
      continue;
    }
    if (r.form.phase !== "ready") continue;
    asks.push(...pendingOf(r, now, isId), ...queueAsksOf(r, isId));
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

export const boardHash = (open?: string): string => "#/asks" + (open ? "/" + encodeURIComponent(open) : "");
