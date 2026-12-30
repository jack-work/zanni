import { useEffect, useMemo, useRef, useState } from "react";
import { useAtomValue } from "jotai";
import {
  Stage,
  TreePicture,
  nestItems,
  plural,
  trailTo,
  type Places,
  type TreeItem,
  type TreeNodeData,
  type TreePictureHandle,
} from "zanni-react";
import { away } from "../order/august";
import { hashAtom } from "../order/state";
import { Find } from "../comedia/find";
import { Theme } from "../comedia/theme";
import "../comedia/comedia.css";
import "./repo.css";
import { baseOf, headOf, isSpan, parseRepo, repoHash, spanOf } from "./address";
import { RepoCalls, overHttp, type Commit, type Refs, type RepoInfo } from "./calls";
import { theMill } from "./mill";
import { Reading, useAsked } from "./reading";
import { ROOT, changesTree, filesTree, pathOf } from "./repo-tree";

const OPEN_MOST = 60;
const BRANCHES_MOST = 30;
const TRIED_MOST = 6;
const MILL = "the made-up mill";
const NOWHERE: Places = {};

const go = (hash: string): void => {
  window.location.hash = hash;
};

function CommitLine({ commit }: { commit: Commit }) {
  return (
    <p>
      {commit.subject}
      <span className="rep-where">
        {[commit.short, commit.author, away(commit.time * 1000 - Date.now())].join(", ")}
      </span>
    </p>
  );
}

function Branches({ id, refs, at }: { id: string; refs: Refs; at: string }) {
  const [all, setAll] = useState(false);
  const own = refs.refs
    .filter((r) => r.kind === "branch")
    .sort((a, b) => (b.time ?? 0) - (a.time ?? 0));
  const shown = all ? own : own.slice(0, BRANCHES_MOST);
  return (
    <section>
      <h3>{plural(own.length, "branch", "branches")}</h3>
      <ul className="rep-branches">
        {shown.map((r) => (
          <li key={r.name} aria-current={headOf(at) === r.name ? "true" : undefined}>
            <b>{r.name}</b>
            <span className="rep-where">
              {[r.subject, r.time && away(r.time * 1000 - Date.now())].filter(Boolean).join(", ")}
            </span>
            <span className="com-acts">
              {r.name !== refs.branch && (
                <a className="com-btn" href={repoHash(id, spanOf(refs.branch, r.name), ROOT)}>
                  What changed
                </a>
              )}
              <a className="com-btn" href={repoHash(id, r.name, ROOT)}>
                Files
              </a>
            </span>
          </li>
        ))}
      </ul>
      {shown.length < own.length && (
        <button type="button" className="com-btn" onClick={() => setAll(true)}>
          {"Show the other " + (own.length - shown.length)}
        </button>
      )}
    </section>
  );
}

function Repositories({ list }: { list: readonly RepoInfo[] }) {
  return (
    <ul className="com-hits rep-list">
      {list.map((r) => (
        <li key={r.id}>
          <button type="button" onClick={() => go(repoHash(r.id))}>
            {r.title || r.id}
            <span>{r.branch + "  " + r.head.slice(0, 8)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

async function newestWork(calls: RepoCalls, id: string): Promise<string> {
  const { branch, refs } = await calls.refs(id);
  const others = refs
    .filter((r) => r.kind === "branch" && r.name !== branch)
    .sort((a, b) => (b.time ?? 0) - (a.time ?? 0));
  for (const { name } of others.slice(0, TRIED_MOST)) {
    const span = await calls.span(id, spanOf(branch, name)).catch(() => undefined);
    if (span && span.files.length > 0) return spanOf(branch, name);
  }
  return branch;
}

function NoneOpen() {
  const bar = (
    <div className="com-bar">
      <a className="com-mark" href="#/">
        order
      </a>
    </div>
  );
  const words = <p className="com-note">No repositories are open here.</p>;
  return <Stage className="com" bar={bar} canvas={words} storage="comedia.repo" />;
}

export default function RepoApp() {
  const base = document.getElementById("app")?.getAttribute("data-repo") ?? "";
  return base ? <Repo base={base} /> : <NoneOpen />;
}

function Repo({ base }: { base: string }) {
  const hash = useAtomValue(hashAtom);
  const place = parseRepo(hash) ?? { id: "", at: "", node: "" };
  const calls = useMemo(() => new RepoCalls(base === MILL ? theMill : overHttp(base)), [base]);
  const repos = useAsked("repos", () => calls.repos());
  const { id } = place;
  const refs = useAsked("refs " + id, id ? () => calls.refs(id) : undefined);
  const known = refs.look === "here" ? refs.got : undefined;
  const alone = id !== "" && place.at === "";
  const first = useAsked("first " + id + alone, alone ? () => newestWork(calls, id) : undefined);
  const at = place.at || (first.look === "here" ? first.got : "");
  const repo = repos.look === "here" ? repos.got.find((r) => r.id === id) : undefined;
  const failed = [repos, refs].find((a) => a.look === "failed");
  return (
    <Board
      key={id + " " + at}
      calls={calls}
      id={id}
      at={at}
      node={place.node}
      title={repo?.title || id}
      refs={known}
      madeUp={base === MILL}
      list={!id && repos.look === "here" ? repos.got : undefined}
      trouble={failed?.look === "failed" ? failed.why : undefined}
    />
  );
}

interface BoardProps {
  readonly calls: RepoCalls;
  readonly id: string;
  readonly at: string;
  readonly node: string;
  readonly title: string;
  readonly refs: Refs | undefined;
  readonly madeUp: boolean;
  readonly list: readonly RepoInfo[] | undefined;
  readonly trouble: string | undefined;
}

function Board({ calls, id, at, node, title, refs, madeUp, list, trouble }: BoardProps) {
  const picture = useRef<TreePictureHandle>(null);
  const span = isSpan(at);
  const head = headOf(at);
  const files = useAsked("tree " + at, id && at && !span ? () => calls.tree(id, at) : undefined);
  const changes = useAsked("span " + at, id && span ? () => calls.span(id, at) : undefined);
  const nodes = useMemo((): readonly TreeItem[] => {
    if (files.look === "here") return filesTree(title, at, files.got);
    if (changes.look === "here") return changesTree(head, baseOf(at), changes.got);
    return [];
  }, [files, changes, title, at, head]);
  const items = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const roots = useMemo(() => nestItems(nodes), [nodes]);
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [places, setPlaces] = useState<Places>(NOWHERE);
  const above = useMemo(() => new Set(node ? trailTo(items, node) : []), [items, node]);
  const few = span && nodes.length <= OPEN_MOST;
  const open = (n: TreeNodeData, depth: number): boolean =>
    folds.get(n.id) ?? (depth === 0 || few || above.has(n.id));
  const toggle = (n: TreeNodeData, to: boolean) => setFolds((was) => new Map(was).set(n.id, to));
  const item = items.get(node);
  const path = item ? pathOf(item.id) : "";
  const there = item !== undefined;
  useEffect(() => {
    if (!there) return;
    setFolds((was) => new Map([...was, ...[...above].map((up) => [up, true] as const)]));
    picture.current?.show(node);
  }, [there, node]);

  const choose = (to: string) => {
    const chosen = items.get(to);
    if (chosen?.face?.kind !== "folder") return go(repoHash(id, at, to));
    setFolds((was) => new Map(was).set(to, !(was.get(to) ?? (few || above.has(to)))));
  };
  const order = nodes.filter((n) => n.face?.kind === "file");
  const nth = order.findIndex((n) => n.id === node);
  const step = (by: number) => {
    const to = order[nth + by];
    return (
      <button
        type="button"
        className="com-btn"
        disabled={!to}
        onClick={() => to && go(repoHash(id, at, to.id))}
      >
        {by < 0 ? "Previous" : "Next"}
      </button>
    );
  };
  const commit = files.look === "here" ? files.got.commit : undefined;
  const change =
    changes.look === "here" ? changes.got.files.find((c) => c.path === path) : undefined;
  const other = refs && head !== refs.branch;

  const bar = (
    <div className="com-bar">
      <a className="com-mark" href="#/">
        order
      </a>
      {id && (
        <a className="com-btn rep-back" href={repoHash()}>
          Repositories
        </a>
      )}
      {nodes.length > 0 && <Find items={nodes} onPick={choose} />}
      {other && at && (
        <div className="com-views" role="group" aria-label="What is shown">
          {(
            [
              ["Changes", spanOf(refs.branch, head), span],
              ["Files", head, !span],
            ] as const
          ).map(([words, to, on]) => (
            <button
              key={words}
              type="button"
              className="com-btn"
              aria-pressed={on}
              onClick={() => go(repoHash(id, to, path && node))}
            >
              {words}
            </button>
          ))}
        </div>
      )}
      <Theme />
      {madeUp && <span className="rep-made-up">made up</span>}
    </div>
  );
  const why =
    trouble ??
    [files, changes].flatMap((a) => (a.look === "failed" ? [a.why] : []))[0] ??
    (list ? undefined : "Reading.");
  const canvas = (
    <div className="com-canvas">
      {roots.length > 0 ? (
        <TreePicture
          ref={picture}
          label={title}
          roots={roots}
          chosen={item?.id}
          open={open}
          listsAtLeft
          onToggle={toggle}
          onChoose={choose}
          places={places}
          onPlace={(one, x, y) =>
            setPlaces(({ [one]: _, ...was }) => ({ ...was, [one]: { x, y } }))
          }
          onReturn={(one) => setPlaces(({ [one]: _, ...was }) => was)}
          onTidy={() => setPlaces(NOWHERE)}
        />
      ) : list ? (
        <Repositories list={list} />
      ) : (
        <p className="com-note">{why}</p>
      )}
      {roots.length > 0 && node && !there && (
        <p className="com-note rep-missing" role="status">
          {(pathOf(node) || node) + " is not in " + (span ? "these changes." : "these files.")}
        </p>
      )}
      {roots.length > 0 && nodes.length === 1 && <p className="com-note">Nothing changed.</p>}
    </div>
  );
  const pane = item && (
    <>
      {path ? (
        <>
          <p className="com-acts">
            {step(-1)}
            {step(1)}
            <button
              type="button"
              className="com-btn"
              onClick={() => void navigator.clipboard?.writeText(path)}
            >
              Copy path
            </button>
          </p>
          <Reading calls={calls} id={id} at={at} path={path} change={change} />
        </>
      ) : (
        <div className="rep-reading">
          <p className="com-acts">
            <a className="com-btn rep-link" href={repoHash()}>
              All repositories
            </a>
          </p>
          <h2>{title}</h2>
          {commit && <CommitLine commit={commit} />}
          {changes.look === "here" && changes.got.head && (
            <>
              <CommitLine commit={changes.got.head} />
              <p>{plural(changes.got.count, "commit", "commits") + " over " + baseOf(at)}</p>
            </>
          )}
          {refs && <Branches id={id} refs={refs} at={at} />}
        </div>
      )}
    </>
  );
  return (
    <Stage
      className="com"
      bar={bar}
      canvas={canvas}
      pane={pane}
      paneKey={item && at + item.id}
      paneLabel="Details"
      paneTitle={
        item && (path ? nth + 1 + " of " + plural(order.length, "file", "files") : item.title)
      }
      onClosePane={() => go(repoHash(id, at))}
      storage="comedia.repo"
      paneWidth={640}
    />
  );
}
