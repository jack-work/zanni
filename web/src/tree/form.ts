import { FormsClient, webSocketDial, type Dial, type Json, type JsonObject } from "figaro-forms";
import { endpointUrl } from "figaro-forms/auth";
import type { TreeView } from "./auth";
import { paintFamily } from "./paint";

export const ENDPOINT_PATH = "/_figaro/";

const isObject = (v: unknown): v is Record<string, Json> =>
  v != null && typeof v === "object" && !Array.isArray(v);

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

const event = (v: unknown) =>
  isObject(v) ? { date: text(v.date), place: text(v.place) } : { date: null, place: null };

function ids(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string");
  if (!isObject(v)) return [];
  const order = (k: string) => {
    const e = v[k];
    return isObject(e) && typeof e.order === "number" ? e.order : Number.POSITIVE_INFINITY;
  };
  return Object.keys(v).sort((a, b) => order(a) - order(b) || (a < b ? -1 : a > b ? 1 : 0));
}

const entries = (v: unknown): [string, Record<string, Json>][] =>
  isObject(v)
    ? Object.keys(v)
        .sort()
        .flatMap((k) => (isObject(v[k]) ? [[k, v[k] as Record<string, Json>]] : []))
    : [];

function spellings(v: unknown): { name: string; source: string }[] {
  const listed = Array.isArray(v) ? v : isObject(v) ? ids(v).map((k) => v[k]) : [];
  return listed.flatMap((a) =>
    isObject(a) && typeof a.name === "string" && typeof a.source === "string"
      ? [{ name: a.name, source: a.source }]
      : [],
  );
}

export function treeFromForm(state: JsonObject): unknown {
  const people = entries(state.people).map(([id, p]) => {
    const aka = spellings(p.aka);
    return {
      id,
      name: text(p.name),
      given: text(p.given),
      family: text(p.family),
      living: typeof p.living === "boolean" ? p.living : null,
      born: event(p.born),
      died: event(p.died),
      ...(aka.length ? { aka } : {}),
    };
  });
  const known = new Set(people.map((p) => p.id));
  const unions = entries(state.unions).map(([id, u]) => ({
    id,
    partners: ids(u.partners).filter((p) => known.has(p)),
    children: ids(u.children).filter((p) => known.has(p)),
  }));
  const collections = entries(state.collections).map(([, c]) => ({
    title: text(c.title) ?? "",
    kind: text(c.kind) ?? "set",
    root: text(c.root),
    members: ids(c.members),
  }));
  return { version: 1, people, unions, ...(collections.length ? { collections } : {}) };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const anonymousDial = (): Dial => webSocketDial({ url: () => endpointUrl(ENDPOINT_PATH) });

export interface FormLine {
  readonly box: HTMLElement;
  say(s: string): void;
}

function line(head: HTMLElement | null): FormLine {
  const box = document.createElement("p");
  box.className = "tree-form-line";
  box.setAttribute("role", "status");
  head?.append(box);
  return { box, say: (s) => void (box.textContent = s) };
}

export async function bootForm(
  view: TreeView,
  opts: { ref: string; dial: Dial; label: string; patienceMs?: number },
): Promise<{ client: FormsClient; line: FormLine }> {
  const root = document.documentElement;
  root.setAttribute("data-tree-readonly", "");
  root.setAttribute("data-tree-form", "");
  view.canonical = false;
  const status = line(view.head);
  status.say(`Reading ${opts.label} through the figaro endpoint…`);
  const client = new FormsClient({ dial: opts.dial, client: "zanni-tree" });
  const form = client.retain(opts.ref);
  let painted = -1;
  let frame = 0;
  const paint = () => {
    frame = 0;
    const s = form.status;
    if (s.phase !== "ready" || s.version === painted) return;
    const first = painted < 0;
    try {
      paintFamily(view, treeFromForm(form.root), null, true, first);
      painted = s.version;
      root.classList.remove("tree-failed");
      status.say(`Live from ${opts.label}, version ${s.version}.`);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      status.say(`${cap(opts.label)} could not be shown: ${why}.`);
    }
  };
  const later = () => {
    frame ||= requestAnimationFrame(paint);
  };
  form.onStatus(() => {
    const s = form.status;
    if (s.phase === "failed" || s.phase === "gone" || s.phase === "incompatible") {
      root.classList.add("tree-failed");
      const why = s.error ?? s.refusal?.reason ?? s.phase;
      status.say(
        painted < 0
          ? `${cap(opts.label)} could not be read (${why}), so the page's own copy is shown.`
          : `${cap(opts.label)} stopped updating (${why}); the last version stays.`,
      );
      return;
    }
    if (s.freshness !== "current" && painted >= 0) status.say(`Reconnecting to ${opts.label}…`);
    later();
  });
  form.subscribe([], later);
  later();
  setTimeout(() => {
    if (painted < 0 && !root.classList.contains("tree-failed")) {
      status.say(`${cap(opts.label)} is not answering yet, so the page's own copy is shown.`);
    }
  }, opts.patienceMs ?? 8000);
  return { client, line: status };
}
