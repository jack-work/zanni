import { useMemo, useRef } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { useTick } from "zanni-react";
import { BoardPage } from "./board-page";
import { EntrySheet } from "./entry-sheet";
import { IssuesApp } from "./issues-app";
import { useRoleQueue } from "./role-queue";
import { namerOf } from "./roles";
import { scoped, type PageContext } from "./rows";
import { sameId, type QueueForm } from "./charter";
import type { Standing } from "./derive";
import { issuesRouteAtom } from "./issues-state";
import {
  boardRouteAtom,
  linkAtom,
  openAtom,
  orderClientAtom,
  orderRouteAtom,
  pageAtom,
  treeStateAtom,
  type Page,
} from "./state";

const LOADING = "Loading…";
const ENTRY_GONE = "This entry has left the live queue.";
const NOT_HERE = "This form is not in this command.";

function QueueSheet({
  page,
  queue,
  standing,
  onClose,
}: {
  page: PageContext;
  queue: QueueForm;
  standing: Standing;
  onClose: () => void;
}) {
  const client = useAtomValue(orderClientAtom)!;
  const link = useAtomValue(linkAtom);
  const { form, entries } = useRoleQueue(client, queue.id);
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);
  const shown = page.route.entry ? byId.get(page.route.entry) : undefined;
  return (
    <EntrySheet
      open
      entry={shown}
      byId={byId}
      note={form.ready ? ENTRY_GONE : LOADING}
      standing={standing}
      link={link}
      ctx={scoped(page, queue.id)}
      onClose={onClose}
    />
  );
}

function useLastComplete(now: Page, asked: string | undefined): Page {
  const kept = useRef<{ page: Page; asked: string | undefined }>(undefined);
  if (now.complete) kept.current = { page: now, asked };
  const held = kept.current;
  const standing = held ? now.standing : "current";
  const page =
    !now.complete && held && (held.asked === undefined || held.asked === asked) ? held.page : now;
  return { ...page, standing };
}

function EntryRoute() {
  const client = useAtomValue(orderClientAtom);
  const tree = useAtomValue(treeStateAtom);
  const link = useAtomValue(linkAtom);
  const route = useAtomValue(orderRouteAtom);
  const open = useSetAtom(openAtom);
  const { view, standing } = useLastComplete(useAtomValue(pageAtom), route.central);
  const now = useTick(30_000);
  const nameOf = useMemo(() => namerOf(tree), [tree]);
  const page = useMemo<PageContext>(
    () => ({ now, nameOf, route, openIn: (node, entry) => open({ node, entry }) }),
    [now, nameOf, route, open],
  );
  if (!client || !tree || link === "signedout") return null;
  const close = () => open({});
  const queue =
    view.kind === "ready" ? view.queues.find((q) => sameId(q.id, route.node ?? "")) : undefined;
  if (queue) return <QueueSheet page={page} queue={queue} standing={standing} onClose={close} />;
  return (
    <EntrySheet
      open
      entry={undefined}
      byId={new Map()}
      note={view.kind === "loading" ? LOADING : NOT_HERE}
      standing={standing}
      link={link}
      ctx={scoped(page, route.node ?? "")}
      onClose={close}
    />
  );
}

export function App() {
  const board = useAtomValue(boardRouteAtom);
  const issues = useAtomValue(issuesRouteAtom);
  const route = useAtomValue(orderRouteAtom);
  if (issues) return <IssuesApp />;
  return (
    <>
      <BoardPage open={board?.open} />
      {!board && route.node?.startsWith("@") && route.entry && <EntryRoute />}
    </>
  );
}
