import { Pit as ZPit, PitList, PitRow, glyphs, onTopDialog, shortId, useCoarsePointer } from "../../index";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { PIT_ROWS, type PitRowSpec, type PitView } from "../lib/pit-rows";
import { ControlStatus } from "./control-status";
import { useControls } from "./controls";
import { FigaroSearch } from "./figaro-search";
import { Gear } from "./gear";
import { askHandsFreeOfferAtom, handsFreeAtom, handsFreeLive, handsFreeUsableAtom } from "../state/hands-free";
import { askNotifyHereAtom, bootAtom } from "../state/boot";
import { keyOf } from "../state/composer";
import { attendedFactsAtom, openPitViewAtom, pitSearchingAtom, pitSnapAtom, pitViewAtom } from "../state/pit";
import { attendedAtom, inOrderAtom } from "../state/route";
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
  settings: "Settings",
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
  settings: glyphs["pit.form"],
};

const RowsAtOpening = createContext(PIT_ROWS);

function OneOpening({ children }: { children: ReactNode }) {
  const offered = useAtomValue(handsFreeUsableAtom);
  const live = handsFreeLive(useAtomValue(handsFreeAtom).state);
  const { order, audioUrl } = useAtomValue(bootAtom);
  const [rows] = useState(() => PIT_ROWS.filter((r) => (r.id === "order" ? order !== undefined : r.id === "voice" ? audioUrl !== "" : r.id !== "hands-free" || offered || live)));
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
  const openView = useSetAtom(openPitViewAtom);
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
        <div className="fw-pit-top">
          <h2 className="fw-pit-title">
            {snap === "full" && mark ? <img className="fw-head" alt="" src={mark} /> : <span className="fw-pit-glyph" aria-hidden="true">{view === "settings" ? <Gear /> : FACE[view]}</span>}
            {view === "list" ? name : TITLES[view]}
          </h2>
          {view === "list" && (
            <button type="button" className="fw-gear" data-action="settings" data-skip-autofocus="" aria-label="Settings" title="Settings" onClick={() => openView("settings")}>
              <Gear />
            </button>
          )}
        </div>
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
  const handsFree = handsFreeLive(useAtomValue(handsFreeAtom).state);
  const rows = withLiveSession(useContext(RowsAtOpening), handsFree);
  const { meta, act, off, pressed } = useControls();
  const Count = useAtomValue(bootAtom).order?.Count;

  const draw = (r: PitRowSpec) => (
    <PitRow
      key={r.id}
      glyph={r.tile ? "" : r.glyph}
      label={r.id === "order" && Count ? <OrderLabel word={r.label} Count={Count} /> : (r.tile ?? r.label)}
      meta={r.tile ? undefined : meta[r.id]}
      action={r.id}
      className={r.id === "voice" ? "fw-voice" : r.id === "hands-free" ? "fw-hands" : "fw-pit-act"}
      pressed={pressed(r.id)}
      disabled={off(r.id)}
      onClick={act[r.id]}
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
