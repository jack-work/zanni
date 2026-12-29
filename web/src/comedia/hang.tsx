import { useCallback, useEffect, useMemo, useState } from "react";
import type { TreeItem, TreeOutcome } from "zanni-react";
import { post } from "../order/answer";
import type { Work } from "../order/drawn";

const WORDS = {
  unsure:
    "No reply came, so nobody knows yet whether it is saved. Save again: it is never done twice.",
  away: "The machine that saves it can not be reached now. Save again later.",
  signedOut: "You are signed out. Sign in again, then save.",
};

const SAID_MS = 4000;

interface Hang {
  readonly id: string;
  readonly under: string;
  readonly from: string | undefined;
  readonly busy?: boolean;
  readonly outcome?: TreeOutcome;
  readonly landed?: boolean;
  readonly quiet?: boolean;
}

type Items = ReadonlyMap<string, TreeItem>;
export type WorkOf = (id: string) => Work | undefined;

const inside = (items: Items, id: string, above: string): boolean => {
  const seen = new Set<string>();
  for (
    let at: string | undefined = id;
    at !== undefined && !seen.has(at);
    at = items.get(at)?.parent
  ) {
    if (at === above) return true;
    seen.add(at);
  }
  return false;
};

export function canHang(items: Items, workOf: WorkOf, id: string, under: string): boolean {
  const own = workOf(id);
  const next = workOf(under);
  if (!own || !next || own.closed || next.closed) return false;
  return items.get(id)?.parent !== under && !inside(items, under, id);
}

export function freed(
  nodes: readonly TreeItem[],
  workOf: WorkOf,
  id: string,
  from?: string,
): boolean {
  const up = from === undefined ? undefined : workOf(from);
  if (!up || up.closed || !workOf(id)?.blocks) return false;
  return !nodes.some((n) => {
    const work = n.parent === from && n.id !== id ? workOf(n.id) : undefined;
    return work?.blocks && !work.closed;
  });
}

export function useHang(
  nodes: readonly TreeItem[],
  workOf: WorkOf,
  url: string,
  onSaved: (id: string) => void,
) {
  const [hang, setHang] = useState<Hang>();
  const items = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const there = hang !== undefined && (hang.landed || items.get(hang.id)?.parent === hang.under);
  const saved = hang?.outcome?.ok === true;
  const drawn = useMemo(
    () =>
      hang && !there && items.has(hang.under)
        ? [
            ...nodes.filter((n) => n.id === hang.id).map((n) => ({ ...n, parent: hang.under })),
            ...nodes.filter((n) => n.id !== hang.id),
          ]
        : nodes,
    [nodes, items, there, hang?.id, hang?.under],
  );
  const now = useMemo(() => new Map(drawn.map((n) => [n.id, n])), [drawn]);
  const lost = hang !== undefined && !items.has(hang.id);
  const busy = hang?.busy === true;
  useEffect(() => {
    if (lost || (there && !busy && !saved)) setHang(undefined);
    else if (there && saved) setHang((was) => was && { ...was, landed: true });
  }, [lost, there, busy, saved]);

  useEffect(() => {
    if (!saved) return;
    const clock = setTimeout(() => setHang((was) => was && { ...was, quiet: true }), SAID_MS);
    return () => clearTimeout(clock);
  }, [saved, hang?.id, hang?.under]);

  const mayHang = useCallback(
    (id: string, under: string) => {
      if (hang && (hang.busy || (!saved && hang.id !== id))) return false;
      return canHang(now, workOf, id, under);
    },
    [hang, saved, now, workOf],
  );
  const onHang = (id: string, under: string) => {
    const from = items.get(id)?.parent;
    setHang(from === under ? undefined : { id, under, from });
  };
  const save = async (at: Hang) => {
    const own = workOf(at.id);
    const next = workOf(at.under);
    if (!own || !next) return;
    setHang({ ...at, busy: true, outcome: undefined });
    const outcome = await post(url, { issue: own.ref, under: next.ref, title: own.title }, WORDS);
    setHang({ ...at, outcome });
    if (outcome.ok) onSaved(at.id);
  };

  const name = (id: string | undefined) => (id === undefined ? "" : (items.get(id)?.title ?? ""));
  const bar = hang && !hang.quiet && (
    <section
      className="com-hang"
      aria-label="A change that is not saved yet"
      data-saved={saved || undefined}
    >
      {!saved && (
        <p className="com-hang-what">
          <span>
            Hang <b>{name(hang.id)}</b>
          </span>
          <span>
            under <b>{name(hang.under)}</b>
          </span>
          {hang.from !== undefined && workOf(hang.from) && (
            <span>
              and no longer under <b>{name(hang.from)}</b>
            </span>
          )}
        </p>
      )}
      {!saved && freed(nodes, workOf, hang.id, hang.from) && (
        <p className="com-hang-note">
          Then nothing holds <b>{name(hang.from)}</b> back any more, and it can be worked on.
        </p>
      )}
      {hang.outcome && (
        <p className="com-hang-said" role="status" data-ok={saved}>
          {hang.outcome.said}
        </p>
      )}
      {!saved && (
        <p className="com-hang-acts">
          <button
            type="button"
            className="com-btn com-btn-go"
            disabled={hang.busy}
            onClick={() => void save(hang)}
          >
            {hang.busy ? "Saving" : "Save"}
          </button>
          <button
            type="button"
            className="com-btn"
            disabled={hang.busy}
            onClick={() => setHang(undefined)}
          >
            Undo
          </button>
        </p>
      )}
    </section>
  );
  const pending = hang && !there ? hang.id : undefined;
  const under = pending === undefined ? undefined : hang?.under;
  return {
    nodes: drawn,
    bar,
    pending,
    under,
    said: hang?.outcome?.said,
    ...(url && { mayHang, onHang }),
  };
}
