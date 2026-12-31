import { useSyncExternalStore } from "react";
import type { TreeItem } from "zanni-react";
import type { Voice } from "../order/drawn";
import { RecordRow } from "../order/record-row";
import type { FormsSource } from "../order/tree-forms";

const FIGARO = /^[0-9a-f]{32}$/;

const LIST = "comedia.asked";

export interface AskedList {
  readonly hash: string;
  readonly ids: readonly string[];
}

export function keepList(list: AskedList): void {
  try {
    sessionStorage.setItem(LIST, JSON.stringify(list));
  } catch {
    return;
  }
}

export function listWith(id: string): AskedList | undefined {
  try {
    const list = JSON.parse(sessionStorage.getItem(LIST) ?? "null") as AskedList | null;
    return list?.ids.includes(id) ? list : undefined;
  } catch {
    return undefined;
  }
}

interface Holder {
  readonly id: string;
  readonly target?: string | undefined;
}

export interface ChatWay {
  readonly aria: string;
  readonly words: string;
}

export function chatsWith(
  voices: readonly (Voice | undefined)[],
  arias: ReadonlyMap<string, Holder>,
): ChatWay[] {
  const ways = new Map<string, string>();
  for (const voice of voices) {
    const { name, figaro = "", role } = voice ?? {};
    if (!name || (!figaro && !role)) continue;
    const holder = role ? arias.get(role)?.target : undefined;
    const itself = FIGARO.test(figaro) && arias.has(figaro) ? figaro : undefined;
    const seated = holder && arias.has(holder) ? holder : undefined;
    const add = (aria: string, words: string) => ways.has(aria) || ways.set(aria, words);
    if (itself) {
      const moved = seated !== undefined && seated !== itself;
      add(itself, moved ? "Chat this came from" : "Chat with " + name);
    }
    if (seated) add(seated, "Chat with " + name);
  }
  return [...ways].map(([aria, words]) => ({ aria, words }));
}

interface AskedProps {
  readonly ids: readonly string[];
  readonly items: ReadonlyMap<string, TreeItem>;
  readonly source: FormsSource;
  readonly whyNot: (id: string) => string;
  readonly onPick: (id: string) => void;
}

export function Asked({ ids, items, source, whyNot, onPick }: AskedProps) {
  useSyncExternalStore(source.subscribe, source.snapshot);
  return (
    <section className="com-asked" aria-label="What rang">
      <h1>{ids.length === 1 ? "What rang" : "These " + ids.length + " rang"}</h1>
      <ul className="com-hits">
        {ids.map((id) => {
          const item = items.get(id);
          if (!item) {
            return (
              <li key={id} className="com-asked-none">
                {"Record " + id}
                <span>{whyNot(id) || "Being read."}</span>
              </li>
            );
          }
          return (
            <li key={id}>
              <RecordRow item={item} work={source.work(id)} onPick={onPick} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
