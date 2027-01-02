import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useMedia } from "./lib/media";
import { waysIn } from "./lib/ways";
import { Sheet } from "./sheet";
import { Tree } from "./tree";
import { useCalmTree, type FreshRows } from "./tree-calm";
import type { TreeNodeData } from "./tree-rows";
import { ActForm } from "./tree-act";
import { StateMark, Words } from "./tree-item";
import { levelsWithin, nestItems, trailTo, type TreeDetail, type TreeFact, type TreeItem, type TreeSnapshot, type TreeSource, type TreeStanding } from "./tree-source";

export interface TreeDrawing {
  readonly roots: readonly TreeNodeData[];
  readonly selected: string | undefined;
  readonly fresh: FreshRows;
  readonly activate: (id: string) => boolean;
  readonly open: (id: string) => void;
  readonly levelsWithin: (nodes: number) => number;
}

export interface TreeViewProps {
  source: TreeSource;
  node?: string;
  onNode: (id: string | undefined) => void;
  label: string;
  topInset?: number;
  draw?: (drawing: TreeDrawing) => ReactNode;
}

const NARROW = "(max-width: 900px)";
const ROWS_AT_FIRST = 60;

const STANDING: Record<TreeStanding, string> = {
  loading: "Reading the tree.",
  live: "",
  stale: "Out of date: this is the last state that was read.",
  refused: "This tree is closed to you.",
  gone: "This tree was not found.",
};

type Items = ReadonlyMap<string, TreeItem>;

function NodeLink({ id, items, onNode }: { id: string; items: Items; onNode: (id: string) => void }) {
  const item = items.get(id);
  if (!item) return <span className="zr-td-far">{id}</span>;
  return (
    <button type="button" className="zr-td-node" onClick={() => onNode(id)}>
      <StateMark tone={item.state.tone} />
      <span>{item.title}</span>
    </button>
  );
}

function FactValue({ fact, items, onNode }: { fact: TreeFact; items: Items; onNode: (id: string) => void }) {
  if (fact.node !== undefined) return <NodeLink id={fact.node} items={items} onNode={onNode} />;
  if (fact.link?.startsWith("https://")) {
    return (
      <a href={fact.link} rel="noreferrer noopener" target="_blank">
        {fact.value ?? fact.link}
      </a>
    );
  }
  return <>{fact.value}</>;
}

function Told({ text }: { text: string }) {
  return (
    <p className="zr-td-text">
      {waysIn(text).map((said, i) =>
        "text" in said ? (
          said.text
        ) : (
          <a key={i} className={said.label ? "zr-td-way" : undefined} href={said.href} rel="noreferrer noopener" target="_blank">
            {said.label ? said.label + " " : said.href}
            {said.label && <small>{said.host}</small>}
          </a>
        ),
      )}
    </p>
  );
}

export function TreeStandingLine({ item }: { item: TreeItem }) {
  return (
    <span className="zr-td-standing">
      <StateMark tone={item.state.tone} />
      <span className="zr-ti-state" data-tone={item.state.tone}>
        {item.state.word}
      </span>
      {item.who && <span className="zr-ti-who">{item.who}</span>}
    </span>
  );
}

const NOTE_ROOM = 12;

function bringUp(el: HTMLElement | null | undefined): void {
  let box = el?.parentElement;
  while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
  if (el && box) box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - NOTE_ROOM;
}

function Detail({ item, detail, items, here, onNode, acts, note }: { note?: string | undefined; item: TreeItem; detail: TreeDetail | undefined; items: Items; here: boolean; onNode: (id: string) => void; acts: ReactNode }) {
  const trail = trailTo(items, item.id);
  const article = useRef<HTMLElement>(null);
  const told = note !== undefined && !!detail?.sections.some((s) => s.notes.some((n) => n.id === note));
  useEffect(() => {
    if (told) bringUp(article.current?.querySelector<HTMLElement>(".zr-td-note[data-here]"));
  }, [told, note]);
  return (
    <article ref={article} className="zr-td" data-id={item.id}>
      {!here && <p className="zr-td-fault">This is no longer in the tree.</p>}
      {item.fault && <p className="zr-td-fault">{"Not shown in full: " + item.fault + "."}</p>}
      <h2 className="zr-td-title">{item.title}</h2>
      {!!item.tags?.length && (
        <p className="zr-td-tags">
          <Words words={item.tags} />
        </p>
      )}
      {detail?.text && <Told text={detail.text} />}
      {acts}
      <dl className="zr-td-facts">
        {trail.length > 0 && item.face?.kind !== "person" && (
          <div>
            <dt>part of</dt>
            <dd>
              <NodeLink id={trail[trail.length - 1] as string} items={items} onNode={onNode} />
            </dd>
          </div>
        )}
        {!!item.after?.length && (
          <div>
            <dt>comes after</dt>
            <dd>
              {item.after.map((id) => (
                <NodeLink key={id} id={id} items={items} onNode={onNode} />
              ))}
            </dd>
          </div>
        )}
        {detail?.facts.map((f, i) => (
          <div key={i}>
            <dt>{f.name}</dt>
            <dd>
              <FactValue fact={f} items={items} onNode={onNode} />
            </dd>
          </div>
        ))}
      </dl>
      {detail?.sections.map((s, i) => (
        <section key={i} className="zr-td-section">
          <h3>{s.title}</h3>
          {s.notes.map((n, j) => (
            <div key={j} className="zr-td-note" data-here={note !== undefined && n.id === note ? "" : undefined}>
              {n.head && <p className="zr-td-head">{n.head}</p>}
              <Told text={n.text} />
              {n.nodes?.map((id) => <NodeLink key={id} id={id} items={items} onNode={onNode} />)}
            </div>
          ))}
        </section>
      ))}
    </article>
  );
}

export interface TreeDetailPaneProps {
  source: TreeSource;
  shot: TreeSnapshot;
  node: string;
  onNode: (id: string) => void;
  note?: string | undefined;
}

export function TreeDetailPane({ source, shot, node, onNode, note }: TreeDetailPaneProps) {
  const items = useMemo(() => new Map(shot.nodes.map((n) => [n.id, n])), [shot.nodes]);
  const kept = useRef<{ item: TreeItem; detail: TreeDetail | undefined } | undefined>(undefined);
  const now = items.get(node);
  if (now) kept.current = { item: now, detail: source.detail(now.id) };
  useEffect(() => source.open(node), [source, node]);
  const shown = kept.current?.item.id === node ? kept.current : undefined;
  if (!shown) return <p className="zr-tv-note">This is not in the tree.</p>;
  const acts = source.act && <ActForm key={node} draft={node} action={now && source.actions?.(node)[0]} act={(action, input) => source.act!(node, action.name, input)} />;
  return <Detail item={shown.item} detail={shown.detail} items={items} here={now !== undefined} onNode={onNode} acts={acts} note={note} />;
}

export function TreeView({ source, node, onNode, label, topInset = 0, draw }: TreeViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const { shot, fresh } = useCalmTree(source, box, topInset);
  const narrow = useMedia(NARROW);
  const roots = useMemo(() => nestItems(shot.nodes), [shot.nodes]);
  const items = useMemo(() => new Map(shot.nodes.map((n) => [n.id, n])), [shot.nodes]);
  const first = useRef<{ source: TreeSource; levels: number } | undefined>(undefined);
  if (first.current?.source !== source && shot.standing !== "loading" && roots.length > 0) first.current = { source, levels: levelsWithin(roots, ROWS_AT_FIRST) };
  const levels = first.current?.source === source ? first.current.levels : 0;
  const openAtFirst = useCallback((_id: string, depth: number) => depth < levels, [levels]);
  const kept = useRef<{ item: TreeItem; detail: TreeDetail | undefined } | undefined>(undefined);
  const now = node === undefined ? undefined : items.get(node);
  if (now) kept.current = { item: now, detail: source.detail(now.id) };
  const shown = node !== undefined && kept.current?.item.id === node ? kept.current : undefined;

  useEffect(() => {
    if (node !== undefined) source.open(node);
  }, [source, node]);

  const pick = useRef(onNode);
  pick.current = onNode;
  const activate = useCallback(
    (id: string): boolean => {
      if (!source.detail(id)) return false;
      pick.current(id);
      return true;
    },
    [source],
  );
  const drawing = useMemo<TreeDrawing>(
    () => ({ roots, selected: node, fresh, activate, open: (id) => source.open(id), levelsWithin: (n) => levelsWithin(roots, n) }),
    [roots, node, fresh, activate, source],
  );

  const acts = shown && source.act && (
    <ActForm key={shown.item.id} draft={shown.item.id} action={now && source.actions?.(shown.item.id)[0]} act={(action, input) => source.act!(shown.item.id, action.name, input)} />
  );
  const body: ReactNode = shown ? (
    <Detail item={shown.item} detail={shown.detail} items={items} here={now !== undefined} onNode={onNode} acts={acts} />
  ) : (
    <p className="zr-tv-note">{node === undefined ? "Choose a line to read what stands behind it." : "This is not in the tree."}</p>
  );

  return (
    <div className="zr-tv" data-standing={shot.standing}>
      {STANDING[shot.standing] && (
        <p className="zr-tv-note" role="status">
          {STANDING[shot.standing]}
        </p>
      )}
      {shot.left > 0 && <p className="zr-tv-note">{shot.left + " more are not shown: the tree stops at its limit."}</p>}
      <div className="zr-tv-both">
        <div ref={box} className="zr-tv-tree">
          {draw && roots.length > 0 && shot.standing !== "loading" ? draw(drawing) : <Tree roots={roots} mark="" label={label} testid="tree" selected={node} fresh={fresh} defaultOpen={openAtFirst} onActivate={activate} onOpen={(id) => source.open(id)} empty={shot.standing === "live" ? <p className="zr-tv-note">There is nothing in this tree.</p> : null} />}
        </div>
        {!narrow && (
          <aside className="zr-tv-side" aria-label="Details" tabIndex={0}>
            {shown && <TreeStandingLine item={shown.item} />}
            {body}
          </aside>
        )}
      </div>
      {narrow && (
        <Sheet open={node !== undefined} onClose={() => onNode(undefined)} title={shown ? <TreeStandingLine item={shown.item} /> : "Details"} label="Details" className="zr-tv-sheet">
          {body}
        </Sheet>
      )}
    </div>
  );
}
