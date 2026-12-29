import { useMemo, useState } from "react";
import type { TreeItem } from "zanni-react";

const SHOWN = 30;

const plain = (text: string): string =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const wordsIn = (query: string): string[] => plain(query).split(/\s+/).filter(Boolean);

export function matching(items: readonly TreeItem[], query: string): TreeItem[] {
  const words = wordsIn(query);
  if (words.length === 0) return [];
  const has = (hay: string) => words.every((w) => plain(hay).includes(w));
  const titled = items.filter((n) => has(n.title));
  const known = new Set(titled);
  const spelled = items.filter((n) => {
    return n.names && !known.has(n) && has([n.title, ...n.names].join(" "));
  });
  const named = [...titled, ...spelled];
  const sure = new Set(named);
  const other = items.filter((n) => {
    const tags = n.tags?.map((t) => t.word) ?? [];
    return !sure.has(n) && has([n.title, n.state.word, n.who, n.id, ...tags].join(" "));
  });
  return [...named, ...other];
}

export function spelledAs(item: TreeItem, query: string): string | undefined {
  const missing = wordsIn(query).filter((w) => !plain(item.title).includes(w));
  if (missing.length === 0) return undefined;
  return item.names?.find((name) => missing.every((w) => plain(name).includes(w)));
}

interface Picks {
  readonly items: readonly TreeItem[];
  readonly onPick: (id: string) => void;
  readonly query?: string;
}

export function Hits({ items, onPick, query = "" }: Picks) {
  const said = (n: TreeItem): string => {
    const other = spelledAs(n, query);
    const tags = n.tags?.map((t) => t.word) ?? [];
    return [other && "also " + other, n.state.word, n.who, ...tags].filter(Boolean).join("  ");
  };
  return (
    <ul className="com-hits">
      {items.map((n) => (
        <li key={n.id}>
          <button type="button" onClick={() => onPick(n.id)}>
            {n.title}
            <span>{said(n)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Find({ items, onPick }: Picks) {
  const [query, setQuery] = useState("");
  const found = useMemo(() => matching(items, query), [items, query]);
  const pick = (id: string) => {
    onPick(id);
    setQuery("");
  };
  return (
    <div className="com-find" role="search">
      <input
        type="search"
        aria-label="Find"
        placeholder="Find"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && found[0]) pick(found[0].id);
          if (e.key === "Escape") setQuery("");
        }}
      />
      {query.trim() !== "" && (
        <div className="com-found">
          <Hits items={found.slice(0, SHOWN)} onPick={pick} query={query} />
          <p>
            {found.length > SHOWN && "the first " + SHOWN + " of "}
            {found.length + " found"}
          </p>
        </div>
      )}
    </div>
  );
}
