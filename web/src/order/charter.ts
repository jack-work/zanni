import { isObject, type Json, type JsonObject } from "figaro-forms";
import { text } from "zanni-react/jotai/lib/json";

export interface Chartered {
  readonly root: string;
  readonly central: boolean;
}

export interface QueueForm {
  readonly id: string;
  readonly name: string;
  readonly root: string;
}

export interface CharterRole {
  readonly id: string;
  readonly name: string;
  readonly target: string;
  readonly chartered: Chartered;
}

export const bare = (id: string): string => id.replace(/^@/, "");

export const formId = (id: string): string => (id === "" ? "" : "@" + bare(id));

export const sameId = (a: string, b: string): boolean => a !== "" && bare(a) === bare(b);

export type Canon = (id: string) => string;

export function canonOf(known: Iterable<string>): Canon {
  const full = [...new Set([...known].map(bare))];
  const set = new Set(full);
  return (id) => {
    const b = bare(id);
    if (b.length < 8 || set.has(b)) return b;
    const hits = full.filter((k) => k.startsWith(b));
    return hits.length === 1 ? hits[0]! : b;
  };
}

const formOf = (v: Json | undefined, canon: Canon): string => formId(canon(text(v)));

export const QUEUE_FORM_KIND = "queue-form";

export function queueFormOf(
  id: string,
  rosterName: string,
  root: JsonObject,
  canon: Canon,
): QueueForm | undefined {
  const chartered = root.chartered;
  if (!isObject(chartered) || chartered.kind !== QUEUE_FORM_KIND) return undefined;
  return {
    id: formId(canon(id)),
    name: text(root.name) || rosterName,
    root: formOf(chartered.root, canon),
  };
}

export function charterRoleOf(
  id: string,
  rosterName: string,
  rosterTarget: string,
  root: JsonObject,
  canon: Canon,
): CharterRole | undefined {
  const chartered = root.chartered;
  if (!isObject(chartered) || chartered.kind === QUEUE_FORM_KIND) return undefined;
  return {
    id: formId(canon(id)),
    name: text(root["role-name"]) || text(root.name) || rosterName,
    target: canon(text(root["target-aria"]) || rosterTarget),
    chartered: {
      root: formOf(chartered.root, canon),
      central: chartered["central-command"] === true,
    },
  };
}

export function pickCentral(roles: readonly CharterRole[]): CharterRole | undefined {
  const crowns = roles.filter((r) => r.chartered.central);
  const size = (c: CharterRole): number =>
    roles.filter((r) => sameId(r.chartered.root, c.id)).length;
  return crowns.sort((a, b) => size(b) - size(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
}
