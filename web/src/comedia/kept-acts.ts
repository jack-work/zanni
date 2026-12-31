import type { Unsaved, UnsavedEdits } from "zanni-react/jotai/lib/unsaved";

const KEPT = "comedia.acts";
const DESK = "acts of ";

export const deskOf = (form: string, node: string): string => DESK + form + "#" + node;

type Written = () => readonly Unsaved[];

const desks = new Set<Written>();

export function whileWriting(written: Written): () => void {
  desks.add(written);
  return () => void desks.delete(written);
}

function kept(): readonly Unsaved[] {
  try {
    return JSON.parse(sessionStorage.getItem(KEPT) ?? "[]") as Unsaved[];
  } catch {
    return [];
  }
}

function keep(all: readonly Unsaved[]): void {
  try {
    if (all.length > 0) sessionStorage.setItem(KEPT, JSON.stringify(all));
    else sessionStorage.removeItem(KEPT);
  } catch {
    return;
  }
}

export function keepOverLoads(book: UnsavedEdits): () => void {
  for (const one of kept()) if (!book.at(one.form, one.path)) book.keep(one);
  keep([]);
  const leave = () => {
    const away = book.all().filter((u) => u.form.startsWith(DESK));
    keep([...away, ...[...desks].flatMap((written) => written())]);
  };
  const back = () => keep([]);
  window.addEventListener("pagehide", leave);
  window.addEventListener("pageshow", back);
  return () => {
    window.removeEventListener("pagehide", leave);
    window.removeEventListener("pageshow", back);
    leave();
  };
}
