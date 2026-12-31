import { useAtomValue, useSetAtom, useStore } from "jotai";
import { Suspense, useEffect, useReducer, useRef, useState, type RefObject } from "react";
import type { RecentRow } from "figaro-forms/aria";
import { PitList, PitRow, Spinner, glyphs } from "../../index";
import { byDay, holdDays, whenOf, type DayGroup } from "../lib/chat-days";
import { ORDER_HASH } from "../lib/route";
import { bootAtom, notifyHereAtom, waitsListAtom, waitsReadAtom } from "../state/boot";
import { chatsListedAtom, forksAtom, ownChatsAtom } from "../state/made";
import { unsentChatsAtom } from "../state/outbox";
import { openNewFigaroAtom } from "../state/new-figaro";
import { openPitViewAtom, recentSeenAtom, recentStateAtom } from "../state/pit";
import { attendedAtom, goAtom, inOrderAtom, storeNameAtom } from "../state/route";
import { FigaroSearch } from "./figaro-search";
import { Gear } from "./signs";
import { OlderArias } from "./older";

const COLUMN = ".fw-beside";
const QUESTIONS_MS = 1000;

export interface ChatPanelProps {
  readonly onGone: () => void;
  readonly stays?: boolean;
}

export function ChatPanel({ onGone, stays = false }: ChatPanelProps) {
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
          <button type="button" className="fw-new-chat" data-action="new" onClick={start}>
            <span aria-hidden="true">{glyphs.composer}</span> New chat
          </button>
        }
      >
        <Chats onGone={onGone} stays={stays} />
      </FigaroSearch>
      <Foot onGone={onGone} />
    </>
  );
}

function useSettled(stays: boolean): [RefObject<HTMLDivElement | null>, RefObject<readonly DayGroup<RecentRow>[]>, number] {
  const box = useRef<HTMLDivElement | null>(null);
  const last = useRef<readonly DayGroup<RecentRow>[]>([]);
  const [turn, sortAnew] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!stays) return;
    const column = () => box.current?.closest(COLUMN);
    const settle = () => {
      last.current = [];
      sortAnew();
    };
    const elsewhere = (ev: Event) => {
      if (ev.target instanceof Node && !column()?.contains(ev.target)) settle();
    };
    const left = (ev: PointerEvent) => {
      const at = ev.relatedTarget;
      if (ev.pointerType === "mouse" && ev.target instanceof Node && column()?.contains(ev.target) && !(at instanceof Node && column()?.contains(at))) settle();
    };
    const back = () => document.visibilityState === "visible" && settle();
    document.addEventListener("pointerdown", elsewhere, true);
    document.addEventListener("keydown", elsewhere, true);
    document.addEventListener("pointerout", left);
    document.addEventListener("visibilitychange", back);
    return () => {
      document.removeEventListener("pointerdown", elsewhere, true);
      document.removeEventListener("keydown", elsewhere, true);
      document.removeEventListener("pointerout", left);
      document.removeEventListener("visibilitychange", back);
    };
  }, [stays]);
  return [box, last, turn];
}

function useFirstQuestions(): boolean {
  const asked = useAtomValue(bootAtom).waits !== undefined;
  const read = useAtomValue(waitsReadAtom);
  const [late, setLate] = useState(false);
  const waits = asked && !read && !late;
  useEffect(() => {
    if (!waits) return;
    const enough = setTimeout(() => setLate(true), QUESTIONS_MS);
    return () => clearTimeout(enough);
  }, [waits]);
  return waits;
}

function Chats({ onGone, stays = false }: ChatPanelProps) {
  const recent = useAtomValue(recentStateAtom);
  const attended = useAtomValue(attendedAtom);
  const store = useAtomValue(storeNameAtom);
  const go = useSetAtom(goAtom);
  const seen = useSetAtom(recentSeenAtom);
  const atoms = useStore();
  const [box, last, turn] = useSettled(stays);
  const { List: Waits } = useAtomValue(waitsListAtom);
  const held = useRef(false);
  const own = useAtomValue(ownChatsAtom);
  const forks = useAtomValue(forksAtom);
  const unsent = useAtomValue(unsentChatsAtom);
  useEffect(() => seen(true), [seen]);
  useEffect(() => {
    const now = atoms.get(recentStateAtom);
    if (now === recent && now?.freshness === "current") held.current = true;
  }, [atoms, recent]);
  const first = useFirstQuestions();
  if (!recent) return <p className="fw-note">No store.</p>;
  if (!recent.ready && recent.rows.length === 0) return <p className="fw-note">{recent.error ? "No list of chats: " + recent.error : "Loading"}</p>;
  if (first) return <p className="fw-note">Loading</p>;
  const now = Date.now();
  const listed = new Set(recent.rows.map((r) => r.id));
  const rows = [...own.filter((r) => !listed.has(r.id)), ...recent.rows];
  const days = held.current ? holdDays(last.current, rows, now, own) : byDay(rows, now);
  last.current = days;
  return (
    <div ref={box} className="fw-days">
      {Waits && <Waits turn={turn} />}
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
                meta={
                  forks.has(r.id) ? (
                    <>
                      <span className="fw-row-fork" role="img" aria-label="Fork">
                        {glyphs.fork}
                      </span>
                      {unsent.has(r.id) ? "not sent" : whenOf(r, now)}
                    </>
                  ) : (
                    unsent.has(r.id) ? "not sent" : whenOf(r, now)
                  )
                }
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
      <OlderArias shown={new Set(days.flatMap((d) => d.rows.map((r) => r.id)))} more={recent.more} onVisit={onGone} />
    </div>
  );
}

export function KeepChats() {
  const seen = useAtomValue(recentSeenAtom);
  const made = useAtomValue(ownChatsAtom).length > 0;
  return seen || made ? <Following /> : null;
}

function Following() {
  const recent = useAtomValue(recentStateAtom);
  const own = useAtomValue(ownChatsAtom);
  const listed = useSetAtom(chatsListedAtom);
  useEffect(() => {
    if (recent) listed(recent.rows);
  }, [recent, own, listed]);
  return null;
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
