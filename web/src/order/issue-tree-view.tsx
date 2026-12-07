import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { isOpen, type IssueNode } from "./issue-tree";
import { PROBLEM_WORD, labelOf, statusOf } from "./issue-words";

export const DEPTH_CAP = 10;

export const WINDOW_FROM = 400;

const OVERSCAN = 40;

const ROW_GUESS = 44;

interface Span {
  readonly from: number;
  readonly to: number;
}

const around = (at: number, count: number, n: number): Span => {
  const from = Math.max(0, Math.min(at - OVERSCAN, n - count));
  return { from, to: Math.min(n, from + count) };
};

function seen(list: HTMLElement, rowHeight: number, n: number): Span {
  const pane = list.parentElement;
  const box = list.getBoundingClientRect();
  const scrolls = pane !== null && pane.scrollHeight > pane.clientHeight;
  const view = scrolls ? pane.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
  const top = Math.max(0, view.top - box.top);
  const bottom = Math.max(top, view.bottom - box.top);
  const from = Math.max(0, Math.floor(top / rowHeight) - OVERSCAN);
  return { from: Math.min(from, n), to: Math.min(n, Math.ceil(bottom / rowHeight) + OVERSCAN) };
}

export function Swatch({ status }: { status: string }) {
  return <i className="oi-sw" data-status={status} aria-hidden="true" />;
}

function Row({ node, open, selected, current, link, onSelect, onToggle, grab }: { node: IssueNode; open: boolean; selected: boolean; current: boolean; link: "blocker" | "blocked" | undefined; onSelect: (key: string) => void; onToggle: (key: string, open?: boolean) => void; grab: (key: string, el: HTMLLIElement | null) => void }) {
  const expandable = node.children.length > 0;
  const click = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest(".oi-twist")) return;
    onSelect(node.key);
  };
  return (
    <li
      ref={(el) => grab(node.key, el)}
      className="oi-row"
      role="treeitem"
      aria-level={node.depth + 1}
      aria-expanded={expandable ? open : undefined}
      aria-selected={selected}
      tabIndex={current ? 0 : -1}
      data-key={node.key}
      data-kind={node.kind}
      data-status={statusOf(node)}
      data-problem={node.problem}
      data-depth={Math.min(node.depth, DEPTH_CAP)}
      data-link={link}
      onClick={click}
    >
      <span className="oi-guide" aria-hidden="true" />
      <button type="button" className="oi-twist" tabIndex={-1} aria-label={expandable ? (open ? "Collapse" : "Expand") : undefined} aria-hidden={expandable ? undefined : true} disabled={!expandable} onClick={() => onToggle(node.key)}>
        <span className="oi-caret" data-open={open} />
      </button>
      <Swatch status={statusOf(node)} />
      <span className="oi-text">
        <span className="oi-label">{labelOf(node)}</span>
        <span className="oi-summary" data-empty={node.summary ? undefined : ""}>
          {node.summary || (node.depth === 0 ? "" : "no summary")}
        </span>
      </span>
      <span className="oi-tags">
        {node.problem && (
          <span className="oi-tag" data-tone="problem">
            {PROBLEM_WORD[node.problem]}
          </span>
        )}
        {node.kind === "unlinked" && (
          <span className="oi-tag" data-tone="problem">
            no form
          </span>
        )}
        {node.blockedBy.length > 0 && (
          <span className="oi-tag" data-field="blocked-by" data-tone="edge" title={"blocked by " + node.blockedBy.join(", ")}>
            ⟵ {node.blockedBy.length}
          </span>
        )}
        <span className="oi-tag" data-field="status">
          {statusOf(node)}
        </span>
        {node.dropped + node.unfunded > 0 && (
          <span className="oi-tag" data-field="dropped" data-tone="problem" title={node.dropped + node.unfunded + " more pieces not shown"}>
            +{node.dropped + node.unfunded} not shown
          </span>
        )}
        {expandable && !open && <span className="oi-tag" data-field="folded" title={node.children.length + " folded"}>+{node.children.length}</span>}
      </span>
    </li>
  );
}

export function IssueTree({ rows, openness, selected, linked, onSelect, onToggle }: { rows: readonly IssueNode[]; openness: ReadonlyMap<string, boolean>; selected: string | undefined; linked: ReadonlyMap<string, "blocker" | "blocked">; onSelect: (key: string) => void; onToggle: (key: string, open?: boolean) => void }) {
  const [focus, setFocus] = useState<string>();
  const els = useRef(new Map<string, HTMLLIElement>());
  const moved = useRef<string | undefined>(undefined);
  const list = useRef<HTMLUListElement>(null);
  const rowHeight = useRef(ROW_GUESS);
  const brought = useRef<string | undefined>(undefined);
  const index = new Map(rows.map((r, i) => [r.key, i] as const));
  const current = focus !== undefined && index.has(focus) ? focus : selected !== undefined && index.has(selected) ? selected : rows[0]?.key;
  const windowed = rows.length > WINDOW_FROM;
  const [span, setSpan] = useState<Span>({ from: 0, to: 2 * OVERSCAN });
  const shown: Span = windowed ? { from: Math.min(span.from, rows.length), to: Math.min(span.to, rows.length) } : { from: 0, to: rows.length };

  const reveal = (key: string | undefined): void => {
    const at = key === undefined ? undefined : index.get(key);
    if (!windowed || at === undefined || (at >= shown.from && at < shown.to)) return;
    brought.current = key;
    setSpan(around(at, Math.max(shown.to - shown.from, 2 * OVERSCAN), rows.length));
  };

  useLayoutEffect(() => {
    if (!windowed) return;
    const el = list.current;
    if (!el) return;
    const look = (): void => {
      const drawn = el.querySelectorAll<HTMLElement>(".oi-row");
      if (drawn.length > 0) {
        let sum = 0;
        for (const r of drawn) sum += r.offsetHeight;
        if (sum > 0) rowHeight.current = sum / drawn.length;
      }
      const next = seen(el, rowHeight.current, rows.length);
      setSpan((s) => (s.from === next.from && s.to === next.to ? s : next));
    };
    look();
    const frame = { id: 0 };
    const soon = (): void => {
      if (frame.id) return;
      frame.id = requestAnimationFrame(() => {
        frame.id = 0;
        look();
      });
    };
    window.addEventListener("scroll", soon, { capture: true, passive: true });
    window.addEventListener("resize", soon);
    return () => {
      cancelAnimationFrame(frame.id);
      window.removeEventListener("scroll", soon, { capture: true });
      window.removeEventListener("resize", soon);
    };
  }, [windowed, rows.length]);

  useEffect(() => reveal(selected), [selected, windowed]);

  useEffect(() => {
    const far = brought.current === undefined ? undefined : els.current.get(brought.current);
    if (far) {
      far.scrollIntoView?.({ block: "nearest" });
      brought.current = undefined;
    }
    if (moved.current !== undefined && !index.has(moved.current)) moved.current = undefined;
    const target = moved.current === undefined ? undefined : els.current.get(moved.current);
    if (!target) return;
    target.focus();
    moved.current = undefined;
  });

  const go = (key: string | undefined): void => {
    if (key === undefined) return;
    moved.current = key;
    reveal(key);
    setFocus(key);
  };

  const key = (e: KeyboardEvent<HTMLUListElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const at = current === undefined ? -1 : index.get(current)!;
    const node = rows[at];
    if (!node) return;
    const open = isOpen(node, openness);
    const expandable = node.children.length > 0;
    const act = (fn: () => void): void => {
      e.preventDefault();
      fn();
    };
    switch (e.key) {
      case "ArrowDown":
        return act(() => go(rows[at + 1]?.key));
      case "ArrowUp":
        return act(() => go(rows[at - 1]?.key));
      case "Home":
        return act(() => go(rows[0]?.key));
      case "End":
        return act(() => go(rows[rows.length - 1]?.key));
      case "ArrowRight":
        return act(() => (expandable && !open ? onToggle(node.key, true) : expandable ? go(rows[at + 1]?.key) : undefined));
      case "ArrowLeft":
        return act(() => (expandable && open ? onToggle(node.key, false) : go(node.parent)));
      case "Enter":
      case " ":
        return act(() => {
          onSelect(node.key);
          if (expandable && !open) onToggle(node.key, true);
        });
    }
  };

  return (
    <ul ref={list} className="oi-tree" role="tree" aria-label="Issues" data-rows={rows.length} onKeyDown={key} onFocus={(e) => setFocus((e.target as HTMLElement).closest<HTMLElement>("[data-key]")?.getAttribute("data-key") ?? undefined)}>
      {shown.from > 0 && <li className="oi-gap" role="none" aria-hidden="true" style={{ height: shown.from * rowHeight.current }} />}
      {rows.slice(shown.from, shown.to).map((node) => (
        <Row key={node.key} node={node} open={isOpen(node, openness)} selected={selected === node.key} current={current === node.key} link={linked.get(node.key)} onSelect={onSelect} onToggle={onToggle} grab={(k, el) => (el ? els.current.set(k, el) : els.current.delete(k))} />
      ))}
      {shown.to < rows.length && <li className="oi-gap" role="none" aria-hidden="true" style={{ height: (rows.length - shown.to) * rowHeight.current }} />}
    </ul>
  );
}
