import { atom, useAtom, useAtomValue, useSetAtom } from "jotai";
import { useEffect } from "react";

export const findAtom = atom("");
export const findStepAtom = atom(0);
export const foundAtom = atom<number | undefined>(undefined);

export function finder(query: string): ((...texts: (string | undefined)[]) => boolean) | undefined {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return undefined;
  return (...texts) => {
    const hay = texts.filter(Boolean).join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  };
}

export function useFound(count: number | undefined): void {
  const set = useSetAtom(foundAtom);
  useEffect(() => {
    set(count);
    return () => set(undefined);
  }, [count, set]);
}

export function FindBox() {
  const [query, setQuery] = useAtom(findAtom);
  const step = useSetAtom(findStepAtom);
  const found = useAtomValue(foundAtom);
  const said =
    query.trim() === "" || found === undefined
      ? ""
      : found === 0
        ? "no match"
        : found === 1
          ? "1 match"
          : found + " matches";
  return (
    <div className="ord-find" role="search">
      <input
        type="text"
        role="searchbox"
        className="ord-find-input"
        aria-label="Find on this page"
        placeholder="Find"
        value={query}
        enterKeyHint="search"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            step((n) => n + 1);
          } else if (e.key === "Escape" && query) {
            e.preventDefault();
            setQuery("");
          }
        }}
      />
      <span className="ord-find-count" role="status" data-field="found">
        {said}
      </span>
    </div>
  );
}
