import { useAtomValue, useSetAtom } from "jotai";
import { useRef, useState } from "react";
import { PitList, PitRow } from "zanni-react";
import { dayOf, whenOf } from "zanni-react/jotai/lib/chat-days";
import { answeredAtom, openQuestionAtom, waitingAtom, type Waiting } from "./questions";
import { WaitingRow } from "./row";
import "./waits.css";

const SHOWN = 3;

function askedOn({ id, at }: Waiting, now: number): string {
  const asked = { id, state: "", activeAt: at };
  return dayOf(asked, now) === "Yesterday" ? "yesterday" : whenOf(asked, now);
}

export default function Waits({ turn }: { turn: number }) {
  const waiting = useAtomValue(waitingAtom);
  const answered = useAtomValue(answeredAtom);
  const open = useSetAtom(openQuestionAtom);
  const held = useRef<readonly Waiting[] | undefined>(undefined);
  const heldAt = useRef(turn);
  const [every, setEvery] = useState(false);
  if (heldAt.current !== turn) {
    heldAt.current = turn;
    held.current = undefined;
  }
  held.current = (held.current ?? waiting)?.filter((q) => !answered.has(q.id));
  const rows = held.current ?? [];
  if (rows.length === 0) return null;
  const now = Date.now();
  const still = new Set(waiting?.map((q) => q.id));
  const shown = every ? rows : rows.slice(0, SHOWN);
  const left = rows.length - shown.length;
  return (
    <section className="fw-day wait-list">
      <h3 className="fw-day-name">Waits for you</h3>
      <PitList label="Waits for you">
        {shown.map((q) => (
          <WaitingRow
            key={q.id}
            id={q.id}
            title={q.title}
            who={q.who}
            when={still.has(q.id) ? askedOn(q, now) : "closed"}
            onClick={() => open(q)}
          />
        ))}
        {left > 0 && (
          <PitRow label={left + " more"} action="questions-more" onClick={() => setEvery(true)} />
        )}
      </PitList>
    </section>
  );
}
