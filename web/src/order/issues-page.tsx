import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Sheet, useMedia } from "zanni-react";
import { IssueDetail } from "./issue-detail";
import { IssueTree, Swatch } from "./issue-tree-view";
import {
  CHILDREN_CAP,
  FOREST_CAP,
  ROOTS_CAP,
  blocksOf,
  countsOf,
  isOpen,
  rowsOf,
  trailOf,
  type Forest,
} from "./issue-tree";
import { labelOf } from "./issue-words";
import { findAtom, finder, findStepAtom, useFound } from "./find";
import { READ_WORD } from "./read-words";
import {
  askedRootsAtom,
  issuesAtom,
  issuesRouteAtom,
  openIssueAtom,
  settleIssueAtom,
  type RootsRead,
} from "./issues-state";

const NARROW = "(max-width: 900px)";

const NAMED = 20;

const ROOTS_WHY: Record<RootsRead["look"], string> = {
  ready: "",
  loading: "",
  refused: READ_WORD.refused,
  gone: READ_WORD.gone,
  unreadable: READ_WORD.incompatible,
  failed: READ_WORD.failed,
};

function Counts({ forest }: { forest: Forest }) {
  const { total, pending, byStatus } = countsOf(forest);
  return (
    <span className="oi-counts" data-field="counts">
      <span className="oi-count" data-field="total">
        {total === 1 ? "1 issue" : total + " issues"}
      </span>
      {byStatus.map(([status, n]) => (
        <span key={status} className="oi-count" data-count={status}>
          <Swatch status={status} /> {n} {status}
        </span>
      ))}
      {pending > 0 && (
        <span className="oi-count" data-field="pending-count">
          {pending} pending
        </span>
      )}
    </span>
  );
}

function Notes({
  forest,
  roots,
  unread,
  malformed,
  hasRoots,
}: {
  forest: Forest;
  roots: readonly RootsRead[];
  unread: number;
  malformed: readonly string[];
  hasRoots: boolean;
}) {
  const bad = roots.filter((r) => ROOTS_WHY[r.look]);
  const capped = [...new Set(forest.byKey.values())].filter((n) => n.dropped > 0);
  return (
    <>
      {!hasRoots && forest.roots.length === 0 && (
        <p className="og-note" data-field="no-roots">
          No roots form is named. A queue form names its repos' roots forms in issue_roots; or open
          an issue by its form, #/issues/&lt;form&gt;, or name a roots form with
          ?roots=&lt;form&gt;.
        </p>
      )}
      {bad.map((r) => (
        <p key={r.form} className="og-note" data-field="roots-note">
          Roots form {r.form}: {ROOTS_WHY[r.look]}.
        </p>
      ))}
      {unread > 0 && (
        <p className="og-note" data-field="roots-cap-note">
          {"The page reads at most " +
            ROOTS_CAP +
            " roots forms; " +
            unread +
            " more " +
            (unread === 1 ? "is" : "are") +
            " named and not read."}
        </p>
      )}
      {malformed.length > 0 && (
        <p className="og-note" data-field="issue-roots-note">
          {"issue_roots on " +
            malformed.slice(0, NAMED).join(", ") +
            (malformed.length > NAMED ? " and " + (malformed.length - NAMED) + " more" : "") +
            " names something that is not a form id; it is left out."}
        </p>
      )}
      {capped.map((n) => (
        <p key={n.key} className="og-note" data-field="dropped-note">
          {(n.form ?? labelOf(n)) +
            " lists " +
            n.dropped +
            " pieces past the first " +
            CHILDREN_CAP +
            "; they are not shown or followed."}
        </p>
      ))}
      {forest.unfunded > 0 && (
        <p className="og-note" data-field="unfunded-note">
          {"The page follows at most " +
            FOREST_CAP +
            " pieces; " +
            forest.unfunded +
            " more " +
            (forest.unfunded === 1 ? "is" : "are") +
            " listed and not shown or followed."}
        </p>
      )}
      {forest.problems.length > 0 && (
        <p className="og-note" data-field="problems">
          {forest.problems.length === 1 ? "1 form is" : forest.problems.length + " forms are"} not
          shown in full:{" "}
          {forest.problems
            .slice(0, NAMED)
            .map((p) => (p.form ?? labelOf(p)) + " (" + p.problem + ")")
            .join(", ") +
            (forest.problems.length > NAMED
              ? ", and " + (forest.problems.length - NAMED) + " more"
              : "")}
        </p>
      )}
    </>
  );
}

export function IssuesPage() {
  const { forest, roots, unread, malformed } = useAtomValue(issuesAtom);
  const route = useAtomValue(issuesRouteAtom);
  const named = useAtomValue(askedRootsAtom);
  const open = useSetAtom(openIssueAtom);
  const settle = useSetAtom(settleIssueAtom);
  const narrow = useMedia(NARROW);
  const [openness, setOpenness] = useState<ReadonlyMap<string, boolean>>(new Map());
  const selected = route?.node ? forest.byKey.get(route.node) : undefined;
  const query = useAtomValue(findAtom);
  const step = useAtomValue(findStepAtom);
  const hits = useMemo(() => {
    const match = finder(query);
    if (!match) return undefined;
    return new Set(
      [...new Set(forest.byKey.values())]
        .filter((n) => match(labelOf(n), n.summary, n.topic, n.form, n.owner, n.assignee))
        .map((n) => n.key),
    );
  }, [query, forest]);
  useFound(hits?.size);
  const rows = useMemo(() => {
    if (!hits) return rowsOf(forest, openness);
    const keep = new Set<string>();
    for (const k of hits) {
      keep.add(k);
      for (const up of trailOf(forest, k)) keep.add(up);
    }
    return rowsOf(forest, new Map([...keep].map((k) => [k, true] as const))).filter((n) =>
      keep.has(n.key),
    );
  }, [forest, openness, hits]);
  const stepped = useRef(step);
  useEffect(() => {
    if (step === stepped.current) return;
    stepped.current = step;
    const order = rows.filter((n) => hits?.has(n.key)).map((n) => n.key);
    if (order.length === 0) return;
    open(order[(order.indexOf(selected?.key ?? "") + 1) % order.length]);
  }, [step]);
  const blocks = useMemo(() => blocksOf(forest), [forest]);
  const linked = useMemo(() => {
    const out = new Map<string, "blocker" | "blocked">();
    if (!selected) return out;
    for (const f of selected.blockedBy) {
      const n = forest.byKey.get(f);
      if (n) out.set(n.key, "blocker");
    }
    for (const k of selected.form ? (blocks.get(selected.form) ?? []) : []) out.set(k, "blocked");
    return out;
  }, [selected, forest, blocks]);

  const trail = useMemo(
    () => (selected ? trailOf(forest, selected.key) : []),
    [forest, selected?.key],
  );
  const trailKey = trail.join("\n");

  useEffect(() => {
    if (!selected) return;
    if (route?.node !== selected.key) settle(selected.key);
    setOpenness((m) => {
      const shut = trail.filter((k) => !isOpen(forest.byKey.get(k)!, m));
      return shut.length === 0 ? m : new Map([...m, ...shut.map((k) => [k, true] as const)]);
    });
  }, [selected?.key, trailKey]);

  useEffect(() => {
    if (!selected) return;
    for (const el of document.querySelectorAll<HTMLElement>(".oi-row")) {
      if (el.getAttribute("data-key") === selected.key) el.scrollIntoView({ block: "nearest" });
    }
  }, [selected?.key, rows.length]);

  const toggle = useCallback(
    (key: string, to?: boolean) => {
      const node = forest.byKey.get(key);
      if (!node) return;
      setOpenness((m) => new Map(m).set(key, to ?? !isOpen(node, m)));
    },
    [forest],
  );
  const fold = (to: boolean): void =>
    setOpenness(
      new Map(
        [...forest.byKey.values()]
          .filter((n) => n.children.length > 0)
          .map((n) => [n.key, to] as const),
      ),
    );

  const detail = selected ? (
    <IssueDetail
      node={selected}
      forest={forest}
      blocks={selected.form ? (blocks.get(selected.form) ?? []) : []}
      onOpen={open}
    />
  ) : (
    <p className="og-hint oi-none">Select an issue.</p>
  );

  return (
    <section className="og oi" data-field="issues" data-selected={selected?.key}>
      <div className="og-bar" role="toolbar" aria-label="Issue tree">
        <Counts forest={forest} />
        <span className="og-sep" />
        <button type="button" className="og-chip og-plain" onClick={() => fold(true)}>
          expand all
        </button>
        <button type="button" className="og-chip og-plain" onClick={() => fold(false)}>
          collapse all
        </button>
      </div>
      <Notes
        forest={forest}
        roots={roots}
        unread={unread}
        malformed={malformed}
        hasRoots={named.length > 0 || roots.length > 0}
      />
      <div className="og-wrap">
        <div className="oi-pane">
          {rows.length > 0 ? (
            <IssueTree
              rows={rows}
              openness={openness}
              selected={selected?.key}
              linked={linked}
              onSelect={open}
              onToggle={toggle}
            />
          ) : (
            <p className="og-hint oi-none" data-field="empty">
              No issues to show.
            </p>
          )}
        </div>
        {!narrow && (
          <aside className="og-side" tabIndex={0} aria-label="Details">
            <p className="ord-vh" role="status">
              {selected ? labelOf(selected) : ""}
            </p>
            {detail}
          </aside>
        )}
      </div>
      {narrow && (
        <Sheet
          open={selected !== undefined}
          onClose={() => open(undefined)}
          title={selected ? labelOf(selected) || "Issue" : ""}
          label="Issue detail"
          className="oi-sheet"
        >
          {detail}
        </Sheet>
      )}
    </section>
  );
}
