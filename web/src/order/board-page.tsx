import { useMemo } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Button, stamp, useTick } from "zanni-react";
import { SignedOut } from "zanni-react/jotai/components/signed-out";
import { ageLabel, ageTone, boardOf, type Board, type BoardAsk } from "./board";
import { shortId } from "./roles";
import { orderHash } from "./queue";
import { Status } from "./standing";
import { linkAtom, openAskAtom, orderClientAtom, readsAtom, viewAtom } from "./state";

const TICK_MS = 60_000;

export const ANSWER_NOTE = "Answering here waits on a write grant for this page. Answer the King for now.";

function Age({ ask, now }: { ask: BoardAsk; now: number }) {
  const tone = ageTone(ask.since, now);
  const title = ask.since === undefined ? "No date in the ask" : (ask.approx ? "From a date in its text: " : "Since ") + stamp(ask.since);
  return (
    <span className="ord-ask-age" data-field="age" data-tone={tone} title={title}>
      {(ask.approx ? "~" : "") + ageLabel(ask.since, now)}
    </span>
  );
}

function Links({ ask }: { ask: BoardAsk }) {
  if (ask.links.length === 0) return null;
  return (
    <ul className="ord-ask-links" data-field="links">
      {ask.links.map((l) => (
        <li key={l.href ?? l.label}>
          {l.href ? (
            <a className="ord-link" href={l.href} target="_blank" rel="noopener noreferrer">
              {l.label}
            </a>
          ) : (
            <code className="ord-nolink">{l.label}</code>
          )}
        </li>
      ))}
    </ul>
  );
}

function Body({ ask, central }: { ask: BoardAsk; central: string | undefined }) {
  return (
    <div className="ord-ask-body" data-field="detail">
      {ask.context && ask.context !== ask.ask && <p className="ord-ask-context">{ask.context}</p>}
      <Links ask={ask} />
      <p className="ord-ask-where">
        {ask.since !== undefined && <span>{(ask.approx ? "dated in its text " : "since ") + stamp(ask.since)} · </span>}
        {ask.kind === "queue" ? (
          <a className="ord-link" href={orderHash(central, ask.form, ask.key)}>
            {"queue " + shortId(ask.form) + " / " + ask.key}
          </a>
        ) : (
          <span>{"comms.pending." + ask.key + " on " + shortId(ask.form)}</span>
        )}
      </p>
      <div className="ord-ask-answer" role="group" aria-label="Answer" data-field="answer">
        {["Yes", "No", "Later"].map((word) => (
          <Button key={word} size="compact" disabled>
            {word}
          </Button>
        ))}
        <span className="ord-ask-note">{ANSWER_NOTE}</span>
      </div>
    </div>
  );
}

function Row({ ask, open, now, central, toggle }: { ask: BoardAsk; open: boolean; now: number; central: string | undefined; toggle: (id: string) => void }) {
  return (
    <li className="ord-ask" data-ask={ask.id} data-kind={ask.kind} data-tone={ageTone(ask.since, now)} data-open={open ? "" : undefined}>
      <button type="button" className="ord-ask-head" aria-expanded={open} onClick={() => toggle(ask.id)}>
        <Age ask={ask} now={now} />
        <span className="ord-ask-main">
          <span className="ord-ask-title" data-field="title">
            {ask.title}
          </span>
          <span className="ord-ask-line" data-field="ask">
            {ask.ask}
          </span>
          <span className="ord-ask-meta" data-field="seat">
            {ask.seat + (ask.kind === "queue" ? " · " + ask.state : "")}
          </span>
        </span>
      </button>
      {open && <Body ask={ask} central={central} />}
    </li>
  );
}

function List({ board, open, now }: { board: Board; open: string | undefined; now: number }) {
  const toggle = useSetAtom(openAskAtom);
  const central = useAtomValue(viewAtom).central;
  if (board.asks.length === 0)
    return (
      <p className="ord-note" data-field="empty">
        {board.settled ? "Nothing waits on you." : "Reading the forms…"}
      </p>
    );
  return (
    <ol className="ord-asks" data-field="asks">
      {board.asks.map((a) => (
        <Row key={a.id} ask={a} open={open === a.id} now={now} central={central} toggle={(id) => toggle(open === id ? undefined : id)} />
      ))}
    </ol>
  );
}

export function BoardPage({ open }: { open: string | undefined }) {
  const client = useAtomValue(orderClientAtom);
  const link = useAtomValue(linkAtom);
  const reads = useAtomValue(readsAtom);
  const now = useTick(TICK_MS);
  const board = useMemo(() => boardOf(reads, now), [reads, now]);
  return (
    <div className="ord" data-link={link}>
      <header className="ord-bar">
        <span className="ord-mark">order</span>
        <h1 className="ord-h1">
          Asks for you{board.asks.length > 0 && <span data-field="count"> ({board.asks.length})</span>}
        </h1>
        <a className="ord-link ord-nav" href={orderHash(undefined)}>
          Work orders
        </a>
        <Status link={link} />
      </header>
      <main className="ord-main ord-board" tabIndex={-1}>
        {!client ? (
          <p className="ord-note">No door to figaro.</p>
        ) : link === "signedout" ? (
          <SignedOut client={client} />
        ) : (
          <>
            {board.unread.length > 0 && (
              <p className="ord-standing" role="status" data-field="unread">
                {"Could not read " + board.unread.map(shortId).join(", ") + "; asks there are missing."}
              </p>
            )}
            <List board={board} open={open} now={now} />
          </>
        )}
      </main>
    </div>
  );
}
