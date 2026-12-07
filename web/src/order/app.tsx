import { useEffect, useMemo, useRef } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Button, useTick } from "zanni-react";
import { SignedOut } from "zanni-react/jotai/components/signed-out";
import { boardHash, boardOf, LinkMemo } from "./board";
import { BoardPage } from "./board-page";
import { EntrySheet } from "./entry-sheet";
import { GraphPage } from "./graph-page";
import { IssuesApp } from "./issues-app";
import { useRoleQueue } from "./queue-detail";
import { orderHash } from "./queue";
import { namerOf } from "./roles";
import { scoped, type PageContext } from "./rows";
import { Status, StandingNote } from "./standing";
import { queueFormsOf, sameId, type QueueForm } from "./charter";
import type { MissingWhy, OrderView, Standing } from "./derive";
import { issuesHash } from "./issues-route";
import { issuesRouteAtom } from "./issues-state";
import { boardRouteAtom, carryCentralAtom, linkAtom, openAtom, orderClientAtom, orderRouteAtom, pageAtom, readsAtom, treeStateAtom, type Page } from "./state";

const LOADING = "Loading…";
const ENTRY_GONE = "This entry has left the live queue.";
const NOT_HERE = "This form is not in this command.";

function QueueSheet({ page, queue, standing }: { page: PageContext; queue: QueueForm; standing: Standing }) {
  const client = useAtomValue(orderClientAtom)!;
  const link = useAtomValue(linkAtom);
  const open = useSetAtom(openAtom);
  const { route } = page;
  const { form, entries } = useRoleQueue(client, queue.id);
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);
  const shown = route.entry ? byId.get(route.entry) : undefined;
  return <EntrySheet open entry={shown} byId={byId} note={form.ready ? ENTRY_GONE : LOADING} standing={standing} link={link} ctx={scoped(page, queue.id)} onClose={() => open({ node: route.node })} />;
}

function Detail({ page, view, standing }: { page: PageContext; view: OrderView; standing: Standing }) {
  const link = useAtomValue(linkAtom);
  const open = useSetAtom(openAtom);
  const { route } = page;
  const queue = view.kind === "ready" ? queueFormsOf(view.topology).find((q) => sameId(q.id, route.node ?? "")) : undefined;
  if (queue) return <QueueSheet page={page} queue={queue} standing={standing} />;
  const note = view.kind === "loading" ? LOADING : NOT_HERE;
  return <EntrySheet open entry={undefined} byId={new Map()} note={note} standing={standing} link={link} ctx={scoped(page, route.node ?? "")} onClose={() => open({ node: route.node })} />;
}

const MISSING: Record<MissingWhy, string> = {
  unknown: "No role form with this id is visible to you.",
  closed: "This central command is closed to you.",
  gone: "This central command is gone.",
  unreadable: "Could not read this central command.",
  unchartered: "This form is not a chartered role.",
  queue: "This form is a queue form, not a central command.",
};

function Body({ page, shown }: { page: PageContext; shown: Page }) {
  const client = useAtomValue(orderClientAtom);
  const tree = useAtomValue(treeStateAtom);
  const { view, reads } = shown;
  const link = useAtomValue(linkAtom);
  if (!client || !tree) return <p className="ord-note">No door to figaro.</p>;
  if (link === "signedout")
    return <SignedOut client={client} />;
  if (link === "closed" && view.kind === "loading")
    return (
      <div className="ord-note" role="alert" data-field="closed">
        <p>The connection is closed.</p>
        <Button variant="outline" size="compact" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    );
  if (view.kind === "loading") return <p className="ord-note">{tree.error ? "Could not read the roles: " + tree.error : "Loading the chartered roles…"}</p>;
  if (view.kind === "none") return <p className="ord-note" data-field="none">No chartered central command is visible to you.</p>;
  if (view.kind === "missing") return <p className="ord-note" data-field="missing">{MISSING[view.why]}</p>;
  if (view.kind === "elsewhere")
    return (
      <p className="ord-note" data-field="elsewhere">
        {view.role.name} is not a central command.{" "}
        {view.role.chartered.root && (
          <a className="ord-link" href={orderHash(view.role.chartered.root)}>
            Open its central command
          </a>
        )}
      </p>
    );
  return <GraphPage client={client} view={view} reads={reads} page={page} overrides={view.overrides} />;
}

function useLastComplete(now: Page, asked: string | undefined): Page {
  const kept = useRef<{ page: Page; asked: string | undefined }>(undefined);
  if (now.complete) kept.current = { page: now, asked };
  const held = kept.current;
  const standing = held ? now.standing : "current";
  const page = !now.complete && held && (held.asked === undefined || held.asked === asked) ? held.page : now;
  return { ...page, standing };
}

function OrderApp() {
  const link = useAtomValue(linkAtom);
  const tree = useAtomValue(treeStateAtom);
  const route = useAtomValue(orderRouteAtom);
  const open = useSetAtom(openAtom);
  const shown = useLastComplete(useAtomValue(pageAtom), route.central);
  const carry = useSetAtom(carryCentralAtom);
  const now = useTick(30_000);
  useEffect(() => {
    if (shown.view.central) carry();
  }, [shown.view.central, carry]);
  const nameOf = useMemo(() => namerOf(tree), [tree]);
  const page = useMemo<PageContext>(() => ({ now, nameOf, route, openIn: (node, entry) => open({ node, entry }) }), [now, nameOf, route, open]);
  return (
    <div className="ord" data-link={link}>
      <header className="ord-bar">
        <span className="ord-mark">order</span>
        <h1 className="ord-h1">Work orders</h1>
        <AsksLink />
        <a className="ord-link ord-nav" href={issuesHash()}>
          Issues
        </a>
        <Status link={link} />
      </header>
      <main className="ord-main" data-standing={shown.standing} tabIndex={-1}>
        {shown.view.kind !== "loading" && link !== "signedout" && <StandingNote standing={shown.standing} link={link} />}
        <Body page={page} shown={shown} />
      </main>
      {route.node && route.entry && route.node.startsWith("@") && <Detail page={page} view={shown.view} standing={shown.standing} />}
    </div>
  );
}

function AsksLink() {
  const reads = useAtomValue(readsAtom);
  const memo = useMemo(() => new LinkMemo(), []);
  const count = useMemo(() => boardOf(reads, 0, [], memo).asks.length, [reads, memo]);
  return (
    <a className="ord-link ord-nav" href={boardHash()} data-field="asks-link" data-count={count}>
      {"Asks" + (count > 0 ? " " + count : "")}
    </a>
  );
}

export function App() {
  const board = useAtomValue(boardRouteAtom);
  const issues = useAtomValue(issuesRouteAtom);
  return issues ? <IssuesApp /> : board ? <BoardPage open={board.open} /> : <OrderApp />;
}
