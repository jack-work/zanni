import { useAtomValue, useSetAtom } from "jotai";
import { Suspense, useRef } from "react";
import type { RecentRow } from "figaro-forms/aria";
import { PitList, PitRow, Spinner, glyphs } from "../../index";
import { byDay, holdDays, whenOf, type DayGroup } from "../lib/chat-days";
import { ORDER_HASH } from "../lib/route";
import { bootAtom, notifyHereAtom } from "../state/boot";
import { openNewFigaroAtom } from "../state/new-figaro";
import { openPitViewAtom, recentStateAtom } from "../state/pit";
import { attendedAtom, goAtom, inOrderAtom, storeNameAtom } from "../state/route";
import { FigaroSearch } from "./figaro-search";
import { Gear } from "./gear";
import { OlderArias } from "./older";

export interface ChatPanelProps {
  readonly onGone: () => void;
  readonly hold?: boolean;
}

export function ChatPanel({ onGone, hold = false }: ChatPanelProps) {
  const openNew = useSetAtom(openNewFigaroAtom);
  const start = () => {
    onGone();
    openNew();
  };
  return (
    <>
      <FigaroSearch
        onVisit={onGone}
        lead={
          <button type="button" className="fw-new-chat" data-action="new" data-autofocus="" onClick={start}>
            <span aria-hidden="true">{glyphs.composer}</span> New chat
          </button>
        }
      >
        <Chats onGone={onGone} hold={hold} />
      </FigaroSearch>
      <Foot onGone={onGone} />
    </>
  );
}

function Chats({ onGone, hold }: ChatPanelProps) {
  const recent = useAtomValue(recentStateAtom);
  const attended = useAtomValue(attendedAtom);
  const store = useAtomValue(storeNameAtom);
  const go = useSetAtom(goAtom);
  const touched = useRef(false);
  const last = useRef<readonly DayGroup<RecentRow>[]>([]);
  if (!recent) return <p className="fw-note">No store.</p>;
  if (!recent.ready && recent.rows.length === 0) return <p className="fw-note">{recent.error ? "No list of chats: " + recent.error : "Loading"}</p>;
  const now = Date.now();
  const days = hold || touched.current ? holdDays(last.current, recent.rows, now) : byDay(recent.rows, now);
  last.current = days;
  return (
    <div
      className="fw-days"
      onPointerEnter={() => (touched.current = true)}
      onPointerLeave={() => (touched.current = false)}
    >
      {days.map(({ day, rows }) => (
        <section key={day} className="fw-day">
          <h3 className="fw-day-name">{day}</h3>
          <PitList label={day}>
            {rows.map((r) => (
              <PitRow
                key={r.id}
                id={r.id}
                action="chat"
                glyph={r.state === "active" ? <Spinner /> : ""}
                label={r.title}
                meta={whenOf(r, now)}
                current={attended?.aria === r.id}
                onClick={() => {
                  onGone();
                  go({ store, aria: r.id });
                }}
              />
            ))}
          </PitList>
        </section>
      ))}
      <OlderArias shown={new Set(recent.rows.map((r) => r.id))} more={recent.more} onVisit={onGone} />
    </div>
  );
}

function Foot({ onGone }: ChatPanelProps) {
  const openView = useSetAtom(openPitViewAtom);
  const { order, notify, look, mark } = useAtomValue(bootAtom);
  const rings = useAtomValue(notifyHereAtom);
  const inOrder = useAtomValue(inOrderAtom);
  const Says = rings && notify ? notify.Says : look?.Says;
  return (
    <div className="fw-foot">
      <div className="fw-places">
        {order && (
          <button
            type="button"
            data-action="order"
            aria-current={inOrder ? "true" : undefined}
            onClick={() => {
              onGone();
              window.location.hash = ORDER_HASH;
            }}
          >
            Order
            <Suspense fallback={null}>
              <order.Count />
            </Suspense>
          </button>
        )}
        <button type="button" data-action="tree" onClick={() => openView("tree")}>
          Tree
        </button>
      </div>
      <button type="button" className="fw-gear" data-action="settings" onClick={() => openView("settings")}>
        {mark && <img className="fw-head" alt="" src={mark} />}
        <span className="fw-gear-words">
          <span>Settings</span>
          {Says && (
            <small>
              <Suspense fallback="…">
                <Says />
              </Suspense>
            </small>
          )}
        </span>
        <Gear />
      </button>
    </div>
  );
}
