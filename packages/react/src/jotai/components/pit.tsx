import { Pit as ZPit, PitList, PitRow, bellGlyph, glyphs, onTopDialog, shortId, useCoarsePointer } from "../../index";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { PIT_ROWS, EFFORT_KEY, byLastUsed, valueAt, type PitRowId, type PitRowSpec, type PitView } from "../lib/pit-rows";
import { MODEL_KEY } from "../lib/models";
import { ControlStatus } from "./control-status";
import { FigaroSearch } from "./figaro-search";
import { linkAtom } from "../state/aria";
import { toggleVoiceAtom, voiceAtom } from "../state/audio";
import { askHandsFreeOfferAtom, handsFreeAtom, handsFreeLive, handsFreeUsableAtom, toggleHandsFreeAtom } from "../state/hands-free";
import { askNotifyHereAtom, bootAtom, notifyHereAtom } from "../state/boot";
import { composerAtom, forkAtom, keyOf } from "../state/composer";
import { openNewFigaroAtom } from "../state/new-figaro";
import { attendedFactsAtom, boundStateAtom, markPitUsedAtom, pitSearchingAtom, pitSnapAtom, pitUsedAtom, pitViewAtom, queueStateAtom, recentStateAtom, treeStateAtom } from "../state/pit";
import { attendedRowAtom } from "../state/roster";
import { attendedAtom, inOrderAtom } from "../state/route";
import { ORDER_HASH } from "../lib/route";
import { Component, Suspense, createContext, lazy, useContext, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { focusViewStart } from "../lib/pit-focus";

const loadViews = () => import("./pit-views");
let PitViews = lazy(loadViews);
let viewsBroken = false;

function freshViews() {
  if (!viewsBroken) return;
  viewsBroken = false;
  PitViews = lazy(loadViews);
}

class PitViewsLoaded extends Component<{ view: PitView }, { failed: boolean }> {
  override state = { failed: false };
  constructor(props: { view: PitView }) {
    super(props);
    freshViews();
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    viewsBroken = true;
  }
  retry = () => {
    freshViews();
    this.setState({ failed: false });
  };
  override render() {
    if (this.state.failed) return <ViewsMissing onRetry={this.retry} />;
    return (
      <Suspense fallback={null}>
        <PitViews view={this.props.view} />
      </Suspense>
    );
  }
}

function ViewsMissing({ onRetry }: { onRetry: () => void }) {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const back = () => {
      setOnline(true);
      onRetry();
    };
    const gone = () => setOnline(false);
    window.addEventListener("online", back);
    window.addEventListener("offline", gone);
    if (navigator.onLine !== online) (navigator.onLine ? back : gone)();
    return () => {
      window.removeEventListener("online", back);
      window.removeEventListener("offline", gone);
    };
  }, [onRetry, online]);
  return (
    <>
      <p className="fw-note" role="alert">
        {online ? "This view did not load. The app may have been updated." : "Offline. This view loads when you reconnect."}
      </p>
      <PitList>
        <PitRow glyph={glyphs["pit.form"]} label="Try again" onClick={onRetry} />
        {online && <PitRow glyph={glyphs["pit.form"]} label="Reload the app" onClick={() => location.reload()} />}
      </PitList>
    </>
  );
}

const TITLES: Record<PitView, string> = {
  list: "",
  state: "State",
  "fork-at": "Fork at turn",
  tree: "Tree",
  recent: "Recent",
  queue: "Queue",
  models: "Models",
  outfits: "Outfits",
  notify: "Notifications",
};

const FACE: Record<PitView, string> = {
  list: glyphs["pit.form"],
  state: glyphs["pit.form"],
  "fork-at": glyphs.fork,
  tree: glyphs["pit.troupe"],
  recent: glyphs["pit.form"],
  queue: glyphs["pit.queue"],
  models: glyphs["pit.models"],
  outfits: glyphs["pit.models"],
  notify: bellGlyph,
};

const RowsAtOpening = createContext(PIT_ROWS);

function OneOpening({ children }: { children: ReactNode }) {
  const used = useAtomValue(pitUsedAtom);
  const offered = useAtomValue(handsFreeUsableAtom);
  const live = handsFreeLive(useAtomValue(handsFreeAtom).state);
  const { order, audioUrl } = useAtomValue(bootAtom);
  const notifyHere = useAtomValue(notifyHereAtom);
  const here: Partial<Record<PitRowId, boolean>> = { order: order !== undefined, voice: audioUrl !== "", notify: notifyHere, "hands-free": offered || live };
  const [rows] = useState(() => byLastUsed(PIT_ROWS.filter((r) => here[r.id] ?? true), used));
  return <RowsAtOpening.Provider value={rows}>{children}</RowsAtOpening.Provider>;
}

function withLiveSession(rows: readonly PitRowSpec[], live: boolean): readonly PitRowSpec[] {
  return !live || rows.some((r) => r.id === "hands-free") ? rows : [...rows, ...PIT_ROWS.filter((r) => r.id === "hands-free")];
}

export function Pit({ head, chat = false }: { head?: ReactNode; chat?: boolean }) {
  const [asked, setSnap] = useAtom(pitSnapAtom);
  const behind = useAtomValue(inOrderAtom) && chat;
  const snap = behind ? "closed" : asked;
  const [view, setView] = useAtom(pitViewAtom);
  const searching = useAtomValue(pitSearchingAtom);
  const { mark } = useAtomValue(bootAtom);
  const attended = useAtomValue(attendedAtom);
  const own = useAtomValue(attendedFactsAtom);
  const closed = snap === "closed";
  const askOffer = useSetAtom(askHandsFreeOfferAtom);
  const askNotifyHere = useSetAtom(askNotifyHereAtom);
  useEffect(() => {
    if (closed) return setView("list");
    loadViews().catch(() => {});
    void askNotifyHere();
  }, [closed, setView, askNotifyHere]);
  useEffect(() => {
    if (!closed && attended) askOffer(keyOf(attended.store, attended.aria));
  }, [closed, attended, askOffer]);
  const coarse = useCoarsePointer();
  useEffect(() => {
    if (closed || (document.activeElement && document.activeElement !== document.body)) return;
    focusViewStart(coarse);
  }, [view, closed, coarse]);
  const name = attended ? own?.mantra || shortId(attended.aria) : "figaro web";
  return (
    <ZPit className="fw-pit" label={view === "list" ? "Controls" : TITLES[view]} snap={snap} onSnapChange={setSnap} head={head} still={view === "list" && !searching}>
      <OneOpening>
        <h2 className="fw-pit-title">
          {snap === "full" && mark ? <img className="fw-head" alt="" src={mark} /> : <span className="fw-pit-glyph" aria-hidden="true">{FACE[view]}</span>}
          {view === "list" ? name : TITLES[view]}
        </h2>
        {view === "list" && (
          <FigaroSearch>
            <ControlList />
            {attended && <ControlStatus attended={attended} />}
          </FigaroSearch>
        )}
        {view !== "list" && (
          <div
            className="fw-pit-view"
            onKeyDown={(ev) => {
              if (ev.key !== "Escape" || ev.defaultPrevented || ev.nativeEvent.isComposing || ev.keyCode === 229 || !onTopDialog(ev.currentTarget)) return;
              ev.preventDefault();
              ev.stopPropagation();
              setView("list");
            }}
          >
            <PitList>
              <PitRow glyph="‹" label={name} name={"Back to " + name} className="fw-pit-back" onClick={() => setView("list")} />
            </PitList>
            <PitViewsLoaded key={view} view={view} />
          </div>
        )}
      </OneOpening>
    </ZPit>
  );
}

function OrderLabel({ word, Count }: { word: string; Count: ComponentType }) {
  return (
    <>
      {word}
      <Suspense fallback={null}>
        <Count />
      </Suspense>
    </>
  );
}

function ControlList() {
  const setSnap = useSetAtom(pitSnapAtom);
  const setView = useSetAtom(pitViewAtom);
  const markUsed = useSetAtom(markPitUsedAtom);
  const attended = useAtomValue(attendedAtom);
  const link = useAtomValue(linkAtom);
  const forking = useAtomValue(composerAtom(attended ? keyOf(attended.store, attended.aria) : "")).forking;
  const bound = useAtomValue(boundStateAtom);
  const tree = useAtomValue(treeStateAtom);
  const recent = useAtomValue(recentStateAtom);
  const queue = useAtomValue(queueStateAtom);
  const row = useAtomValue(attendedRowAtom);
  const voice = useAtomValue(voiceAtom);
  const toggleVoice = useSetAtom(toggleVoiceAtom);
  const handsFree = handsFreeLive(useAtomValue(handsFreeAtom).state);
  const handsFreeUsable = useAtomValue(handsFreeUsableAtom);
  const rows = withLiveSession(useContext(RowsAtOpening), handsFree);
  const toggleHandsFree = useSetAtom(toggleHandsFreeAtom);
  const openNew = useSetAtom(openNewFigaroAtom);
  const fork = useSetAtom(forkAtom);
  const live = link === "live";
  const Count = useAtomValue(bootAtom).order?.Count;

  const meta: Partial<Record<PitRowId, string>> = {
    state: valueAt(bound?.root, EFFORT_KEY) ?? "",
    tree: tree?.nodes.size ? String(tree.nodes.size) : "",
    recent: recent?.rows.length ? String(recent.rows.length) : "",
    queue: queue?.rows.length ? String(queue.rows.length) : "",
    models: valueAt(bound?.root, MODEL_KEY) ?? "",
    outfits: row?.outfit_name ?? "",
    voice: voice ? "on" : "off",
    "hands-free": handsFree ? "on" : "off",
  };
  const act: Record<PitRowId, () => void> = {
    new: () => {
      setSnap("closed");
      openNew();
    },
    state: () => setView("state"),
    "tail-fork": () => {
      setSnap("closed");
      void fork(0);
    },
    "fork-at": () => setView("fork-at"),
    tree: () => setView("tree"),
    recent: () => setView("recent"),
    order: () => {
      setSnap("closed");
      window.location.hash = ORDER_HASH;
    },
    queue: () => setView("queue"),
    models: () => setView("models"),
    outfits: () => setView("outfits"),
    voice: () => toggleVoice(),
    "hands-free": () => toggleHandsFree(),
    notify: () => setView("notify"),
  };
  const off = (id: PitRowId): boolean => (id === "tail-fork" ? !attended || !live || forking : id === "state" || id === "fork-at" || id === "outfits" || id === "queue" ? !attended : id === "hands-free" ? !handsFree && !handsFreeUsable : false);

  const draw = (r: (typeof PIT_ROWS)[number]) => (
    <PitRow
      key={r.id}
      glyph={r.tile ? "" : r.glyph}
      label={r.id === "order" && Count ? <OrderLabel word={r.label} Count={Count} /> : (r.tile ?? r.label)}
      meta={r.tile ? undefined : meta[r.id]}
      action={r.id}
      className={r.id === "voice" ? "fw-voice" : r.id === "hands-free" ? "fw-hands" : "fw-pit-act"}
      pressed={r.id === "voice" ? voice : r.id === "hands-free" ? handsFree : undefined}
      disabled={off(r.id)}
      onClick={() => {
        markUsed(r.id);
        act[r.id]();
      }}
    />
  );
  return (
    <>
      <PitList label="Controls" className="fw-controls">
        {rows.filter((r) => r.tile).map(draw)}
      </PitList>
      <PitList label="Details">{rows.filter((r) => !r.tile).map(draw)}</PitList>
    </>
  );
}

