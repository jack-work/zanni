import { fmtTokens } from "./status";

export const MODELS_FORM = "@models";
export const MODEL_KEY = "system.model";
export const PICK_METHOD = "figaro.models.pick";
export const CATALOG_IR = 3;

const LEAVES = "models";
const BRANCHES = "upstreams";
const SEP = "/";
const MAX_DEPTH = 6;

export interface ModelEntry {
  readonly id: string;
  readonly name: string;
  readonly context: number;
  readonly long: number;
  readonly prompt: number;
  readonly output: number;
  readonly images: boolean | undefined;
  readonly tools: boolean | undefined;
  readonly reasoning: boolean | undefined;
  readonly efforts: readonly string[];
  readonly src: Readonly<Record<string, string>>;
}

export interface ProviderListing {
  readonly provider: string;
  readonly off: boolean;
  readonly current: boolean;
  readonly listedAt: number;
  readonly triedAt: number;
  readonly error: string;
  readonly models: readonly ModelEntry[];
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const bool = (v: unknown): boolean | undefined => (typeof v === "boolean" ? v : undefined);

function entryOf(id: string, raw: Obj): ModelEntry | undefined {
  if (raw.hidden === true) return undefined;
  const ctx = isObj(raw.context) ? raw.context : {};
  const src: Record<string, string> = {};
  if (isObj(raw.src)) for (const [k, v] of Object.entries(raw.src)) if (typeof v === "string") src[k] = v;
  return {
    id,
    name: str(raw.name),
    context: num(ctx.default),
    long: num(ctx.long),
    prompt: num(raw.max_prompt),
    output: num(raw.max_output),
    images: bool(raw.images),
    tools: bool(raw.tools),
    reasoning: bool(raw.reasoning),
    efforts: Array.isArray(raw.efforts) ? raw.efforts.filter((e): e is string => typeof e === "string") : [],
    src,
  };
}

function walk(node: Obj, prefix: string, depth: number, out: ModelEntry[]) {
  const leaves = node[LEAVES];
  if (isObj(leaves)) {
    for (const [id, raw] of Object.entries(leaves)) {
      if (!isObj(raw)) continue;
      const e = entryOf(prefix + id, raw);
      if (e) out.push(e);
    }
  }
  const branches = node[BRANCHES];
  if (isObj(branches) && depth < MAX_DEPTH) {
    for (const [name, sub] of Object.entries(branches)) if (isObj(sub)) walk(sub, prefix + name + SEP, depth + 1, out);
  }
}

export function catalogOf(root: unknown): ProviderListing[] {
  if (!isObj(root)) return [];
  const out: ProviderListing[] = [];
  for (const [provider, raw] of Object.entries(root)) {
    if (!isObj(raw)) continue;
    const models: ModelEntry[] = [];
    walk(raw, "", 1, models);
    models.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    out.push({ provider, off: raw.catalog_off === true, current: raw.ir === CATALOG_IR, listedAt: num(raw.refreshed_at), triedAt: num(raw.attempted_at), error: str(raw.error), models });
  }
  return out.sort((a, b) => (a.provider < b.provider ? -1 : a.provider > b.provider ? 1 : 0));
}

function ago(ms: number): string {
  if (ms < 60_000) return "just now";
  if (ms < 3_600_000) return Math.floor(ms / 60_000) + "m ago";
  if (ms < 48 * 3_600_000) return Math.floor(ms / 3_600_000) + "h ago";
  return Math.floor(ms / (24 * 3_600_000)) + "d ago";
}

export function providerStatus(p: ProviderListing, now: number): string {
  if (p.off && !p.error) return "catalog off";
  const parts: string[] = [];
  if (p.listedAt) parts.push("listed " + ago(now - p.listedAt));
  else if (!p.error) parts.push("not listed yet");
  if (p.error) parts.push("failed" + (p.triedAt ? " " + ago(now - p.triedAt) : ""));
  return parts.join("; ");
}

export function displayName(m: ModelEntry): string {
  return m.name && m.name.toLowerCase() !== m.id.toLowerCase() ? m.name : "";
}

const yes = (v: boolean | undefined): string => (v === undefined ? "" : v ? "yes" : "no");

export function modelFacts(m: ModelEntry): [string, string][] {
  const facts: [string, string][] = [["Id", m.id]];
  const named = displayName(m);
  if (named) facts.push(["Name", named]);
  if (m.context) facts.push(["Context", fmtTokens(m.context) + (m.long ? ", long " + fmtTokens(m.long) : "")]);
  if (m.prompt) facts.push(["Prompt", fmtTokens(m.prompt)]);
  if (m.output) facts.push(["Max out", fmtTokens(m.output)]);
  for (const [label, v] of [["Images", m.images], ["Tools", m.tools], ["Reasoning", m.reasoning]] as const) if (yes(v)) facts.push([label, yes(v)]);
  if (m.efforts.length) facts.push(["Efforts", m.efforts.join(", ")]);
  const src = [...new Set(Object.values(m.src))].sort();
  if (src.length) facts.push(["Source", src.join(", ")]);
  return facts;
}

export interface Worn {
  readonly provider: string;
  readonly model: string;
}

export function wornOf(bound: unknown): Worn {
  const system = isObj(bound) && isObj(bound.system) ? bound.system : {};
  return { provider: str(system.provider), model: str(system.model) };
}

export function isWorn(worn: Worn, provider: string, model: string): boolean {
  return worn.provider === provider && worn.model === model;
}

export function whyNotOffered(p: ProviderListing, m: ModelEntry, worn: Worn, live: boolean): string {
  if (isWorn(worn, p.provider, m.id)) return "This figaro wears it now.";
  if (!live) return "Not offered while the link is down.";
  if (!p.current) return "Not offered: the daemon lists this provider in a form this view does not read.";
  return "";
}

export interface PickParams {
  readonly figaro_id: string;
  readonly provider: string;
  readonly model: string;
}

export function pickParams(aria: string, provider: string, model: string): PickParams {
  return { figaro_id: aria, provider, model };
}

export function pickQuestion(provider: string, model: string): string {
  return "Use " + provider + " " + model + " for this figaro?";
}

export function pickWritten(provider: string, model: string): string {
  return "Written: this figaro now uses " + provider + " " + model + ".";
}

export function pickRefused(err: unknown): string {
  return "Refused: " + reasonOf(err);
}

export function reasonOf(err: unknown): string {
  return err instanceof Error && err.message ? err.message : typeof err === "string" && err ? err : "no reason given";
}

export function pickUnanswered(err: unknown, provider: string, model: string, reread: Worn | undefined): string {
  const head = "No answer (" + reasonOf(err) + ")";
  if (!reread) return head + ": whether the pick was written is unknown.";
  if (isWorn(reread, provider, model)) return head + ", but this figaro now uses " + provider + " " + model + ": the pick was written.";
  return head + ": this figaro still uses " + (reread.provider || "no provider") + " " + (reread.model || "no model") + "; the pick may yet land.";
}
