import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { glyphs } from "./glyphs";
import { Glyph } from "./ink";
import { useRowWindow } from "./row-window";
import type { FreshRows } from "./tree-calm";
import { ItemRow, railsOf } from "./tree-item";
import { SNIPPET_SEP, treeRows, type RowShown, type TreeNodeData, type TreeRowData } from "./tree-rows";

export interface TreeProps {
  roots: readonly TreeNodeData[];
  mark: string;
  current?: string;
  selected?: string;
  fresh?: FreshRows;
  onOpen?: (id: string) => void;
  defaultOpen?: (id: string, depth: number) => boolean;
  onActivate?: (id: string) => boolean | void;
  onEdit?: (id: string) => void;
  autoFocus?: boolean;
  onRows?: (ids: readonly string[]) => void;
  keys?: Readonly<Record<string, (id: string) => void>>;
  label?: string;
  testid?: string;
  className?: string;
  empty?: ReactNode;
}

const never = () => false;

function siblingSets(rows: readonly TreeRowData[]): { pos: number[]; size: number[] } {
  const count = new Map<string | undefined, number>();
  const pos = rows.map((r) => {
    const n = (count.get(r.parent) ?? 0) + 1;
    count.set(r.parent, n);
    return n;
  });
  return { pos, size: rows.map((r) => count.get(r.parent) as number) };
}

function pathTo(roots: readonly TreeNodeData[], id: string): string[] | undefined {
  const up = new Map<string, string | undefined>();
  const walk = (kids: readonly TreeNodeData[], parent: string | undefined) => {
    for (const k of kids) {
      up.set(k.id, parent);
      walk(k.children ?? [], k.id);
    }
  };
  walk(roots, undefined);
  if (!up.has(id)) return undefined;
  const path: string[] = [];
  for (let at = up.get(id); at !== undefined; at = up.get(at)) path.unshift(at);
  return path;
}

function PlainRow({ r, mark, selected, onFold }: { r: TreeRowData; mark: string; selected: boolean; onFold: (() => void) | undefined }) {
  const m = r.shown;
  return (
    <>
      <Glyph glyph={selected ? mark : ""} className="zr-tree-mark" />
      {Array.from({ length: r.depth }, (_, i) => (
        <span key={i} className="zr-tree-indent" aria-hidden="true" />
      ))}
      <span
        className={r.expandable ? "zr-tree-disclosure" : "zr-tree-pad"}
        aria-hidden="true"
        onClick={
          onFold &&
          ((e) => {
            e.stopPropagation();
            onFold();
          })
        }
      />
      <span className="zr-tree-label" data-tone="body">
        {m?.label ?? r.label}
      </span>
      {r.leaf ? (
        <>
          <span className="zr-tree-colon">{": " + r.gap}</span>
          <span className="zr-tree-value">
            {m?.value ?? r.value}
          </span>
        </>
      ) : r.inline ? (
        <span className="zr-tree-peek">{": " + r.inline}</span>
      ) : (
        <>
          {r.count !== null && <span className="zr-tree-count">{" (" + r.count + ")"}</span>}
          {r.peek && <span className="zr-tree-peek">{"  " + r.peek}</span>}
        </>
      )}
      {r.role && (
        <span className="zr-tree-role" data-tone="holder">
          {"  "}
          {r.role}
        </span>
      )}
      {r.mantra && (
        <span className="zr-tree-mantra" data-tone="quiet">
          {"  "}
          {m?.mantra ?? JSON.stringify(r.mantra)}
        </span>
      )}
      {r.here && <Glyph glyph={glyphs["state.here"]} className="zr-tree-here" tone="label" />}
      {selected && r.hint && <span className="zr-tree-hint">{"  " + r.hint}</span>}
    </>
  );
}

const ROW_GUESS = 28;

interface Find {
  query: string;
  flat: boolean;
  at: number;
  from: string | undefined;
}

type FindKit = typeof import("./tree-find");

export function Tree({ roots, mark, current, selected: picked, fresh, onOpen, defaultOpen = never, onActivate, onEdit, autoFocus, onRows, keys, label, testid, className, empty }: TreeProps) {
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [cursorId, setCursorId] = useState<string | undefined>(undefined);
  const [find, setFind] = useState<Find | undefined>(undefined);
  const [kit, setKit] = useState<FindKit | undefined>(undefined);
  useEffect(() => {
    if (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) return;
    let mounted = true;
    void import("./tree-find").then(
      (k) => mounted && setKit(k),
      () => {},
    );
    return () => {
      mounted = false;
    };
  }, []);
  const lastKey = useRef("");
  const box = useRef<HTMLDivElement>(null);
  const isOpen = (id: string, depth: number) => chosen.get(id) ?? defaultOpen(id, depth);
  const plain = useMemo(() => treeRows(roots, isOpen), [roots, chosen, defaultOpen]);
  const found = useMemo(() => (find?.query && kit ? kit.search(roots, find.query, find.flat) : undefined), [roots, kit, find?.query, find?.flat]);
  const rows = found?.rows ?? plain;
  const sets = useMemo(() => siblingSets(rows), [rows]);
  const rails = useMemo(() => (rows.some((r) => r.item) ? railsOf(rows, sets.pos, sets.size) : undefined), [rows, sets]);
  const step = found && found.steps.length > 0 ? (find!.at < 0 ? found.best : Math.min(find!.at, found.steps.length - 1)) : -1;
  const there = found ? found.steps[step] : cursorId ?? current;
  const hit = rows.findIndex((r) => r.id === there);
  const at = hit < 0 && !find ? 0 : hit;
  const cursor = rows[at];

  const shown = rows.map((r) => r.id).join("\n");
  useEffect(() => {
    onRows?.(shown ? shown.split("\n") : []);
  }, [shown]);

  useEffect(() => {
    if (autoFocus) box.current?.focus({ preventScroll: true });
  }, [autoFocus, plain.length > 0]);

  const win = useRowWindow(box, rows.length, ".zr-tree-row", ROW_GUESS);
  const bring = useRef<string | undefined>(undefined);
  const placed = useRef<{ id: string; at: number } | undefined>(undefined);
  useEffect(() => {
    if (!cursor) return;
    const moved = placed.current?.id !== cursor.id || (!cursor.item && placed.current.at !== at);
    placed.current = { id: cursor.id, at };
    if (win.reveal(at) || moved) bring.current = cursor.id;
  }, [cursor?.id, at, rows.length]);
  useEffect(() => {
    const id = bring.current;
    if (id === undefined) return;
    const el = document.getElementById("zr-tree-" + id);
    if (!el) return;
    bring.current = undefined;
    el.scrollIntoView?.({ block: "nearest" });
  });

  const shownFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (picked === undefined) shownFor.current = undefined;
    if (picked === undefined || shownFor.current === picked) return;
    const above = pathTo(roots, picked);
    if (!above) return;
    shownFor.current = picked;
    setCursorId(picked);
    setChosen((prev) => (above.every((id, depth) => prev.get(id) ?? defaultOpen(id, depth)) ? prev : new Map([...prev, ...above.map((id) => [id, true] as const)])));
  }, [picked, roots]);

  if (plain.length === 0) return <>{empty ?? null}</>;

  const set = (id: string, open: boolean) => {
    setChosen((prev) => new Map(prev).set(id, open));
    if (open) onOpen?.(id);
  };
  const setAll = (open: boolean) => {
    const all = new Map<string, boolean>();
    const walk = (kids: readonly TreeNodeData[]) => {
      for (const k of kids) {
        if (!k.children?.length) continue;
        all.set(k.id, open);
        walk(k.children);
      }
    };
    walk(roots);
    setChosen(all);
  };
  const toggle = (r: TreeRowData) => r.expandable && set(r.id, !r.open);
  const fold = (r: TreeRowData) => {
    setCursorId(r.id);
    toggle(r);
  };
  const owner = (id: string) => id.split(SNIPPET_SEP)[0] as string;
  const activate = (r: TreeRowData) => {
    if (!onActivate || onActivate(owner(r.id)) === false) toggle(r);
  };
  const moveTo = (i: number) => setCursorId(rows[Math.min(Math.max(i, 0), rows.length - 1)]?.id);
  const begin = () => setFind({ query: "", flat: false, at: -1, from: cursor?.id });
  const end = (keep: string | undefined) => {
    const open = new Map(chosen);
    for (let up = keep && found?.parent.get(owner(keep)); up; up = found?.parent.get(up)) open.set(up, true);
    if (keep) {
      setChosen(open);
      setCursorId(owner(keep));
    } else if (find?.from) setCursorId(find.from);
    setFind(undefined);
    box.current?.focus({ preventScroll: true });
  };
  const hop = (by: number) => {
    const n = found?.steps.length ?? 0;
    if (n > 0) setFind((f) => f && { ...f, at: (((step + by) % n) + n) % n });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (find || e.metaKey || e.altKey || !cursor) return;
    const key = e.ctrlKey ? "^" + e.key : e.key;
    const prev = lastKey.current;
    lastKey.current = key;
    const page = Math.max(Math.floor((box.current?.clientHeight ?? 0) / 28 / 2), 1);
    switch (key) {
      case "j":
      case "^n":
      case "ArrowDown":
        moveTo(at + 1);
        break;
      case "k":
      case "^p":
      case "ArrowUp":
        moveTo(at - 1);
        break;
      case "d":
      case "PageDown":
        moveTo(at + page);
        break;
      case "u":
      case "PageUp":
        moveTo(at - page);
        break;
      case "e":
      case "^e":
      case "^y":
        kit?.scroll(box.current, key === "^y" ? -28 : 28);
        break;
      case "/":
      case "?":
        if (kit) begin();
        break;
      case "G":
      case "End":
        moveTo(rows.length - 1);
        break;
      case "Home":
        moveTo(0);
        break;
      case "g":
        if (prev === "g") {
          moveTo(0);
          lastKey.current = "";
        }
        break;
      case "R":
      case "M":
        if (prev !== "z") return;
        setAll(key === "R");
        lastKey.current = "";
        break;
      case "l":
      case "ArrowRight":
        if (cursor.expandable && !cursor.open) set(cursor.id, true);
        break;
      case "h":
      case "ArrowLeft":
        if (cursor.open) set(cursor.id, false);
        else if (cursor.parent) setCursorId(cursor.parent);
        break;
      case "Enter":
        activate(cursor);
        break;
      default: {
        if (key === "c" && onEdit && cursor.leaf) {
          onEdit(cursor.id);
          break;
        }
        const own = keys?.[key];
        if (!own) return;
        own(cursor.id);
      }
    }
    e.preventDefault();
  };

  return (
    <>
      {find && kit && <kit.Bar query={find.query} tally={found ? (step < 0 ? "none" : step + 1 + "/" + found.steps.length) : ""} edit={(query) => setFind({ ...find, query, at: -1 })} hop={hop} flip={() => setFind({ ...find, flat: !find.flat, at: -1 })} end={(keep) => end(keep ? there : undefined)} />}
      <div ref={box} className={["zr-tree", className].filter(Boolean).join(" ")} role="tree" aria-label={label} data-testid={testid} tabIndex={0} aria-activedescendant={cursor ? "zr-tree-" + cursor.id : undefined} onKeyDown={onKeyDown}>
        {win.shown.from > 0 && <div className="zr-tree-gap" role="none" aria-hidden="true" style={{ height: win.shown.from * win.rowHeight }} />}
        {rows.slice(win.shown.from, win.shown.to).map((r, j) => {
          const selected = win.shown.from + j === at;
          const news = fresh?.get(r.id);
          const onFold = r.expandable && !find ? () => fold(r) : undefined;
          return (
            <div
              key={r.id}
              id={"zr-tree-" + r.id}
              className="zr-tree-row"
              role="treeitem"
              aria-level={r.depth + 1}
              aria-setsize={sets.size[win.shown.from + j]}
              aria-posinset={sets.pos[win.shown.from + j]}
              aria-expanded={r.expandable ? r.open : undefined}
              aria-selected={selected}
              data-id={r.id}
              data-testid={testid && testid + "-row"}
              data-depth={r.depth}
              data-leaf={r.expandable ? undefined : ""}
              data-here={r.here ? "" : undefined}
              data-cursor={selected ? "true" : undefined}
              data-item={r.item ? "" : undefined}
              data-tone={r.item?.state.tone}
              data-picked={r.item && r.id === picked ? "" : undefined}
              data-fresh={news?.kind}
              style={news ? ({ "--zr-turn": news.turn } as CSSProperties) : undefined}
              onClick={() => {
                if (find) return end(r.id);
                setCursorId(r.id);
                if (onEdit && r.leaf) onEdit(r.id);
                else activate(r);
              }}
            >
              {r.item ? <ItemRow row={r} rails={rails?.[win.shown.from + j] ?? []} onFold={onFold} /> : <PlainRow r={r} mark={mark} selected={selected} onFold={onFold} />}
            </div>
          );
        })}
        {win.shown.to < rows.length && <div className="zr-tree-gap" role="none" aria-hidden="true" style={{ height: (rows.length - win.shown.to) * win.rowHeight }} />}
      </div>
    </>
  );
}
