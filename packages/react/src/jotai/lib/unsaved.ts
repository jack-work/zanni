import type { Json, Path } from "figaro-forms";
import type { FieldKind } from "./form-edit";

export interface Unsaved {
  readonly form: string;
  readonly path: Path;
  readonly origin?: string;
  readonly kind: FieldKind;
  readonly draft: string;
  readonly said: string;
  readonly why: string;
  readonly removing?: boolean;
  readonly base?: { readonly value: Json | undefined };
}

const keyOf = (form: string, path: Path): string => JSON.stringify([form, ...path]);

export class UnsavedEdits {
  private kept: ReadonlyMap<string, Unsaved> = new Map();
  private list: readonly Unsaved[] = [];
  private readonly heard = new Set<() => void>();

  subscribe = (changed: () => void): (() => void) => {
    this.heard.add(changed);
    return () => void this.heard.delete(changed);
  };

  all = (): readonly Unsaved[] => this.list;

  at(form: string, path: Path): Unsaved | undefined {
    return this.kept.get(keyOf(form, path));
  }

  namesIn(form: string, path: Path): string[] {
    const under = this.list.filter((u) => u.form === form && u.path.length === path.length + 1);
    return under.filter((u) => path.every((k, i) => u.path[i] === k)).map((u) => u.path[path.length] as string);
  }

  under(form: string, path: Path): boolean {
    return this.list.some((u) => u.form === form && u.path.length > path.length && path.every((k, i) => u.path[i] === k));
  }

  keep(edit: Unsaved): void {
    this.change((next) => next.set(keyOf(edit.form, edit.path), edit));
  }

  drop(form: string, path: Path): void {
    if (this.at(form, path)) this.change((next) => next.delete(keyOf(form, path)));
  }

  private change(how: (next: Map<string, Unsaved>) => void): void {
    const next = new Map(this.kept);
    how(next);
    this.kept = next;
    this.list = [...next.values()];
    for (const h of [...this.heard]) h();
  }
}

const books = new WeakMap<object, UnsavedEdits>();

export function unsavedOf(client: object): UnsavedEdits {
  const known = books.get(client);
  if (known) return known;
  const book = new UnsavedEdits();
  books.set(client, book);
  return book;
}
