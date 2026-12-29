import { useEffect, useMemo, useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  answerStateOf,
  answersLocked,
  answersUnread,
  answerValue,
  checkAnswer,
  pathOfAsk,
  refusalText,
  sha256Hex,
  storedAnswer,
  writeAnswer,
  type AnswerState,
  type Choice,
  type Local,
  UNKNOWN,
} from "./answers";
import { Button, shortId, stamp, useTick } from "zanni-react";
import { SignedOut } from "zanni-react/jotai/components/signed-out";
import {
  ageLabel,
  ageTone,
  askGone,
  boardOf,
  LinkMemo,
  type Board,
  type BoardAsk,
  type Unread,
} from "./board";
import { READ_WORD } from "./read-words";
import { orderHash } from "./queue";
import { StandingNote } from "./standing";
import { OrderBar } from "./bar";
import { findAtom, finder, useFound } from "./find";
import {
  answersFormAtom,
  knownIdsAtom,
  linkAtom,
  localAnswersAtom,
  openAskAtom,
  orderClientAtom,
  orderHomeAtom,
  readsAtom,
  treeStateAtom,
  viewAtom,
} from "./state";

import { standingOf } from "./derive";

const ASK_GONE = "That ask is no longer open.";

const TICK_MS = 60_000;

const WORDS: Record<Choice, string> = { yes: "Yes", no: "No", later: "Later", other: "Other" };

function usePinSha(ask: BoardAsk): string | undefined {
  const text = ask.pin;
  const [sha, setSha] = useState<{ text: string; sha: string }>();
  useEffect(() => {
    let live = true;
    sha256Hex(text).then((h) => live && setSha({ text, sha: h }));
    return () => {
      live = false;
    };
  }, [text]);
  return sha?.text === text ? sha.sha : undefined;
}

function useAnswer(ask: BoardAsk): {
  state: AnswerState;
  sha: string | undefined;
  unread: string | undefined;
  locked: boolean;
} {
  const form = useAtomValue(answersFormAtom);
  const local = useAtomValue(localAnswersAtom).get(ask.id);
  const sha = usePinSha(ask);
  const stored = form?.phase === "ready" ? storedAnswer(form.root, pathOfAsk(ask)) : undefined;
  const unread = answersUnread(form);
  return { state: answerStateOf(stored, local, sha), sha, unread, locked: answersLocked(form) };
}

function stateLine(s: AnswerState): string {
  switch (s.kind) {
    case "none":
    case "checking":
      return "";
    case "pending":
      return "Writing…";
    case "refused":
      return "Refused: " + s.reason + ". Nothing was written; tap again to retry.";
    case "unknown":
      return s.unsent
        ? "Unknown: the form still does not hold it, and this page has it unsent; it may land "
            + "later. Check again before tapping."
        : "Unknown: no reply in time, so the answer may or may not land. Check before tapping "
            + "again.";
    case "written":
      return "Written: " + WORDS[s.answer.choice] + ". Waiting for the King to fold it.";
    case "waiting":
      return (
        "Answered " +
        WORDS[s.answer.choice] +
        " " +
        stamp(Date.parse(s.answer.at)) +
        ", waiting for the King to fold."
      );
    case "stale":
      return (
        "Answered " +
        WORDS[s.answer.choice] +
        " " +
        stamp(Date.parse(s.answer.at)) +
        " to an earlier text. The ask has changed since: answer again."
      );
  }
}

function AnswerBox({ ask, answer }: { ask: BoardAsk; answer: ReturnType<typeof useAnswer> }) {
  const client = useAtomValue(orderClientAtom);
  const [local, setLocal] = useAtom(localAnswersAtom);
  const [note, setNote] = useState("");
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState("");
  const { state, sha, unread, locked } = answer;
  const mine = local.get(ask.id);
  const busy =
    state.kind === "pending" || state.kind === "unknown" || sha === undefined || !client || locked;
  const put = (next: Local | undefined) =>
    setLocal((m) => {
      const out = new Map(m);
      if (next) out.set(ask.id, next);
      else out.delete(ask.id);
      return out;
    });
  const tap = async (choice: Choice) => {
    if (!client || sha === undefined || mine?.phase === "pending" || mine?.phase === "unknown") {
      return;
    }
    const value = answerValue(choice, note, sha, new Date());
    setChecked("");
    put({ phase: "pending", at: value.at });
    const r = await writeAnswer(client.forms, pathOfAsk(ask), value);
    put(
      r.ok
        ? { phase: "written", at: value.at }
        : r.refusal.kind === UNKNOWN
          ? { phase: "unknown", at: value.at, unsent: false }
          : { phase: "refused", reason: refusalText(r) },
    );
  };
  const check = async () => {
    if (!client || mine?.phase !== "unknown" || checking) return;
    setChecking(true);
    const r = await checkAnswer(client.forms, pathOfAsk(ask), mine.at);
    setChecking(false);
    setChecked(
      r === "absent"
        ? "Not on the form: nothing was written. Tap to answer."
        : typeof r === "object"
          ? "Could not check: " + refusalText(r) + "."
          : "",
    );
    if (r === "written") put({ phase: "written", at: mine.at });
    else if (r === "absent") put(undefined);
    else if (r === "unsent") put({ ...mine, unsent: true });
  };
  const chosen = "answer" in state && state.kind !== "stale" ? state.answer.choice : undefined;
  return (
    <div className="ord-ask-answer" data-field="answer" data-state={state.kind}>
      <textarea
        className="ord-ask-text"
        data-field="note"
        rows={2}
        placeholder="Note (needed for Other)"
        aria-label="Note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="ord-ask-choices" role="group" aria-label="Answer">
        {(Object.keys(WORDS) as Choice[]).map((c) => (
          <Button
            key={c}
            size="compact"
            variant={chosen === c ? "accent" : "outline"}
            data-choice={c}
            aria-pressed={chosen === c}
            disabled={busy || (c === "other" && note.trim() === "")}
            onClick={() => void tap(c)}
          >
            {WORDS[c]}
          </Button>
        ))}
      </div>
      {state.kind === "unknown" && (
        <Button
          size="compact"
          variant="outline"
          data-action="check"
          disabled={checking}
          onClick={() => void check()}
        >
          {checking ? "Checking…" : "Check the form"}
        </Button>
      )}
      {unread && (
        <span className="ord-ask-note" data-field="answers-unread">
          {"Could not read the answers: " + unread}
        </span>
      )}
      <span className="ord-ask-note" role="status" data-field="answer-state">
        {stateLine(state)}
      </span>
      {checked && (
        <span className="ord-ask-note" data-field="checked">
          {checked}
        </span>
      )}
    </div>
  );
}


function Age({ ask, now }: { ask: BoardAsk; now: number }) {
  const tone = ageTone(ask.since, now);
  const title =
    ask.since === undefined
      ? "No date in the ask"
      : (ask.approx ? "From a date in its text: " : "Since ") + stamp(ask.since);
  return (
    <span
      className="ord-ask-age"
      data-field="age"
      data-tone={tone}
      data-approx={ask.approx || undefined}
      title={title}
    >
      {ask.approx && <span className="ord-vh">about </span>}
      {ageLabel(ask.since, now)}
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

function Body({
  ask,
  central,
  answer,
}: {
  ask: BoardAsk;
  central: string | undefined;
  answer: ReturnType<typeof useAnswer>;
}) {
  const home = useAtomValue(orderHomeAtom);
  return (
    <div className="ord-ask-body" data-field="detail">
      {ask.context && ask.context !== ask.ask && <p className="ord-ask-context">{ask.context}</p>}
      <Links ask={ask} />
      <p className="ord-ask-where">
        {ask.since !== undefined && (
          <span>{(ask.approx ? "dated in its text " : "since ") + stamp(ask.since)} · </span>
        )}
        {ask.kind === "queue" ? (
          <a className="ord-link" href={home + orderHash(central, ask.form, ask.key)}>
            {"queue " + shortId(ask.form) + " / " + ask.key}
          </a>
        ) : (
          <span>{"comms.pending." + ask.key + " on " + shortId(ask.form)}</span>
        )}
      </p>
      <AnswerBox ask={ask} answer={answer} />
    </div>
  );
}

function Who({ ask, mark }: { ask: BoardAsk; mark: string | undefined }) {
  const { name, form, listed } = ask.asker;
  return (
    <span className="ord-ask-meta" data-field="who">
      <span data-field="asker" data-listed={listed ? "" : undefined} title={form}>
        {name ? name + " " + shortId(form) : shortId(form)}
      </span>
      {!listed && (
        <span
          className="ord-ask-unverified"
          data-field="unverified"
          title="This form is not in the roster"
        >
          {" · unverified"}
        </span>
      )}
      {ask.claim && (
        <span data-field="claim" title="Written in the ask itself, not checked">
          {" · says “" + ask.claim + "”"}
        </span>
      )}
      {(ask.kind === "queue" ? " · " + ask.state : "") + (mark ? " · " + mark : "")}
    </span>
  );
}

const MARK: Partial<Record<AnswerState["kind"], string>> = {
  pending: "writing",
  refused: "refused",
  unknown: "unknown",
  written: "answered",
  waiting: "answered",
  stale: "stale answer",
};

function Row({
  ask,
  open,
  now,
  central,
  toggle,
}: {
  ask: BoardAsk;
  open: boolean;
  now: number;
  central: string | undefined;
  toggle: (id: string) => void;
}) {
  const answer = useAnswer(ask);
  const mark = MARK[answer.state.kind];
  return (
    <li
      className="ord-ask"
      data-ask={ask.id}
      data-kind={ask.kind}
      data-tone={ageTone(ask.since, now)}
      data-open={open ? "" : undefined}
      data-answer={answer.state.kind}
    >
      <button
        type="button"
        className="ord-ask-head"
        aria-expanded={open}
        onClick={() => toggle(ask.id)}
      >
        <Age ask={ask} now={now} />
        <span className="ord-ask-main">
          <span className="ord-ask-title" data-field="title">
            {ask.title}
          </span>
          <span className="ord-ask-line" data-field="ask">
            {ask.ask}
          </span>
          <Who ask={ask} mark={mark} />
        </span>
      </button>
      {open && <Body ask={ask} central={central} answer={answer} />}
    </li>
  );
}

function List({ board, open, now }: { board: Board; open: string | undefined; now: number }) {
  const toggle = useSetAtom(openAskAtom);
  const central = useAtomValue(viewAtom).central;
  const query = useAtomValue(findAtom);
  const shown = useMemo(() => {
    const match = finder(query);
    return match
      ? board.asks.filter((a) => match(a.title, a.ask, a.context, a.asker.name, a.key))
      : board.asks;
  }, [board.asks, query]);
  useFound(finder(query) ? shown.length : undefined);
  if (board.asks.length > 0 && shown.length === 0) {
    return (
      <p className="ord-note" data-field="no-match">
        No ask matches.
      </p>
    );
  }
  if (board.asks.length === 0) {
    return board.unread.length > 0 && board.settled ? null : (
      <p className="ord-note" data-field="empty">
        {board.settled ? "Nothing waits on you." : "Reading the forms…"}
      </p>
    );
  }
  return (
    <ol className="ord-asks" data-field="asks">
      {shown.map((a) => (
        <Row
          key={a.id}
          ask={a}
          open={open === a.id}
          now={now}
          central={central}
          toggle={(id) => toggle(open === id ? undefined : id)}
        />
      ))}
    </ol>
  );
}

function unreadLine(unread: readonly Unread[]): string {
  return (
    "Could not read " +
    unread
      .map((u) => shortId(u.id) + (u.why === READ_WORD.failed ? "" : " (" + u.why + ")"))
      .join(", ") +
    ", so any asks there are missing from this list."
  );
}

export function BoardPage({ open }: { open: string | undefined }) {
  const client = useAtomValue(orderClientAtom);
  const link = useAtomValue(linkAtom);
  const reads = useAtomValue(readsAtom);
  const known = useAtomValue(knownIdsAtom);
  const tree = useAtomValue(treeStateAtom);
  const now = useTick(TICK_MS);
  const memo = useMemo(() => new LinkMemo(), []);
  const board = useMemo(() => boardOf(reads, now, known, memo), [reads, now, known, memo]);
  const standing =
    board.settled && tree
      ? standingOf({
          live: link === "live",
          complete: true,
          tree: tree.freshness,
          forms: reads.map((r) => r.form),
        })
      : "current";
  return (
    <div className="ord" data-link={link}>
      <OrderBar
        here="asks"
        link={link}
        asks={board.asks.length}
        title={
          <>
            Asks for you
            {board.asks.length > 0 && <span data-field="count"> ({board.asks.length})</span>}
          </>
        }
      />
      <main className="ord-main ord-board" tabIndex={-1}>
        {!client ? (
          <p className="ord-note">There is no connection to figaro.</p>
        ) : link === "signedout" ? (
          <SignedOut client={client} />
        ) : link === "closed" && !tree?.ready ? (
          <div className="ord-note" role="alert" data-field="closed">
            <p>The connection is closed.</p>
            <Button variant="outline" size="compact" onClick={() => window.location.reload()}>
              Reload
            </Button>
          </div>
        ) : tree?.error && tree.nodes.size === 0 ? (
          <p className="ord-note" role="alert" data-field="roster-unread">
            {"Could not read the roster of forms (" +
              tree.error +
              "), so this page cannot list any asks."}
          </p>
        ) : (
          <>
            <StandingNote standing={standing} link={link} />
            {tree?.ready && askGone(board, open) && (
              <p className="ord-note" role="status" data-field="gone">
                {ASK_GONE}
              </p>
            )}
            {board.unread.length > 0 && (
              <p className="ord-standing" role="status" data-field="unread">
                {unreadLine(board.unread)}
              </p>
            )}
            <List board={board} open={open} now={now} />
          </>
        )}
      </main>
    </div>
  );
}
