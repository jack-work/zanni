import { isObject, type Json, type JsonObject } from "figaro-forms";
import { instant, text } from "zanni-react/jotai/lib/json";

export interface Actor {
  readonly role: string;
  readonly aria: string;
}

export interface Claim extends Actor {
  readonly at: string;
  readonly leaseUntil: string;
}

export interface Blob {
  readonly uri: string;
  readonly sha256: string;
  readonly bytes: number | undefined;
}

export interface Amendment {
  readonly at: string;
  readonly by: Actor | undefined;
  readonly note: string;
  readonly body: Blob | undefined;
}

export interface Review {
  readonly needed: boolean | undefined;
  readonly commissionedBy: Actor | undefined;
  readonly reviewerRole: string;
  readonly leasedAt: string;
  readonly verdict: string;
}

export interface Entry {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly state: string;
  readonly stateAt: string;
  readonly parent: string;
  readonly children: readonly string[];
  readonly amendments: readonly Amendment[];
  readonly source: string;
  readonly requestedBy: Actor | undefined;
  readonly owner: string;
  readonly claimedBy: Claim | undefined;
  readonly principal: string;
  readonly priority: number | undefined;
  readonly repo: string;
  readonly branch: string;
  readonly commits: readonly string[];
  readonly review: Review | undefined;
  readonly attention: string;
  readonly body: Blob | undefined;
  readonly links: readonly string[];
  readonly extra: readonly (readonly [string, Json])[];
}

export const QUEUE_KEY = "queue";

const KNOWN = new Set([
  "id",
  "kind",
  "title",
  "state",
  "state_at",
  "parent",
  "children",
  "amendments",
  "source",
  "requested_by",
  "owner",
  "claimed_by",
  "principal",
  "priority",
  "repo",
  "branch",
  "commits",
  "review",
  "attention",
  "body",
  "links",
]);

const strings = (v: Json | undefined): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

function actorOf(v: Json | undefined): Actor | undefined {
  if (!isObject(v)) return undefined;
  return { role: text(v.role), aria: text(v.aria) };
}

function blobOf(v: Json | undefined): Blob | undefined {
  if (!isObject(v)) return undefined;
  const uri = text(v.uri);
  if (!uri) return undefined;
  return { uri, sha256: text(v.sha256), bytes: typeof v.bytes === "number" ? v.bytes : undefined };
}

function claimOf(v: Json | undefined): Claim | undefined {
  const actor = actorOf(v);
  if (!actor || !isObject(v)) return undefined;
  return { ...actor, at: text(v.at), leaseUntil: text(v.lease_until) };
}

function amendmentsOf(v: Json | undefined): Amendment[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(isObject)
    .map((a) => ({ at: text(a.at), by: actorOf(a.by), note: text(a.note), body: blobOf(a.body) }));
}

function reviewOf(v: Json | undefined): Review | undefined {
  if (!isObject(v)) return undefined;
  return {
    needed: typeof v.needed === "boolean" ? v.needed : undefined,
    commissionedBy: actorOf(v.commissioned_by),
    reviewerRole: text(v.reviewer_role),
    leasedAt: text(v.leased_at),
    verdict: text(v.verdict),
  };
}

export function entryOf(id: string, raw: JsonObject): Entry {
  return {
    id,
    kind: text(raw.kind),
    title: text(raw.title),
    state: text(raw.state),
    stateAt: text(raw.state_at),
    parent: text(raw.parent),
    children: strings(raw.children),
    amendments: amendmentsOf(raw.amendments),
    source: text(raw.source),
    requestedBy: actorOf(raw.requested_by),
    owner: text(raw.owner),
    claimedBy: claimOf(raw.claimed_by),
    principal: text(raw.principal),
    priority: typeof raw.priority === "number" ? raw.priority : undefined,
    repo: text(raw.repo),
    branch: text(raw.branch),
    commits: strings(raw.commits),
    review: reviewOf(raw.review),
    attention: text(raw.attention),
    body: blobOf(raw.body),
    links: strings(raw.links),
    extra: Object.keys(raw)
      .filter((k) => !KNOWN.has(k))
      .sort()
      .map((k) => [k, raw[k] as Json] as const),
  };
}

export function entriesOf(root: JsonObject | undefined): Entry[] {
  const queue = root?.[QUEUE_KEY];
  if (!isObject(queue)) return [];
  return Object.keys(queue)
    .sort()
    .flatMap((id) => {
      const raw = queue[id];
      return isObject(raw) ? [entryOf(id, raw)] : [];
    });
}

export type Lease =
  { kind: "none" } | { kind: "live"; leftMs: number } | { kind: "lapsed"; overMs: number };

export function leaseOf(claim: Claim | undefined, now: number): Lease {
  const until = claim ? instant(claim.leaseUntil) : undefined;
  if (until === undefined) return { kind: "none" };
  return until > now
    ? { kind: "live", leftMs: until - now }
    : { kind: "lapsed", overMs: now - until };
}

export function safeHref(link: string): string | undefined {
  try {
    const url = new URL(link);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const GITHUB_REF = /^([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)\/([A-Za-z0-9._-]+?)(?:#(\d+))?$/;

export function sourceHref(source: string): string | undefined {
  if (!source.startsWith("github:")) return undefined;
  const rest = source.slice("github:".length);
  const ref = GITHUB_REF.exec(rest);
  if (ref) {
    return "https://github.com/" + ref[1] + "/" + ref[2] + (ref[3] ? "/issues/" + ref[3] : "");
  }
  return safeHref(rest);
}

export interface OrderRoute {
  readonly central: string | undefined;
  readonly node: string | undefined;
  readonly entry: string | undefined;
}

export function parseOrderRoute(hash: string): OrderRoute {
  const [path = ""] = hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/").filter(Boolean);
  const decode = (s: string | undefined): string | undefined => {
    if (!s) return undefined;
    try {
      return decodeURIComponent(s);
    } catch {
      return undefined;
    }
  };
  const central = decode(parts[0]);
  if (!central?.startsWith("@")) return { central: undefined, node: undefined, entry: undefined };
  return { central, node: decode(parts[1]), entry: decode(parts[2]) };
}

export function orderHash(central: string | undefined, node?: string, entry?: string): string {
  if (!central) return "#/";
  const part = (s: string): string => "/" + encodeURIComponent(s);
  return "#" + part(central) + (node ? part(node) + (entry ? part(entry) : "") : "");
}
