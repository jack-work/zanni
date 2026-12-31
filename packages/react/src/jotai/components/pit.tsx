import { type PitSnap, Pit as ZPit, PitList, PitRow, glyphs, onTopDialog, useCoarsePointer } from "../../index";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import type { PitView } from "../lib/pit-rows";
import { ChatPanel } from "./chat-panel";
import { Gear } from "./gear";
import { askNotifyHereAtom, bootAtom } from "../state/boot";
import { besideAtom, pitSearchingAtom, pitSnapAtom, pitViewAtom } from "../state/pit";
import { inOrderAtom } from "../state/route";
import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from "react";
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
  queue: glyphs["pit.queue"],
  models: glyphs["pit.models"],
  outfits: glyphs["pit.models"],
  settings: glyphs["pit.form"],
};

const HEAD_ONLY: PitSnap[] = ["closed"];

export function Pit({ head, chat = false }: { head?: ReactNode; chat?: boolean }) {
  const [asked, setSnap] = useAtom(pitSnapAtom);
  const behind = useAtomValue(inOrderAtom) && chat;
  const [view, setView] = useAtom(pitViewAtom);
  const beside = useAtomValue(besideAtom);
  const headOnly = beside && view === "list";
  const snap = behind || headOnly ? "closed" : asked;
  const searching = useAtomValue(pitSearchingAtom);
  const { mark } = useAtomValue(bootAtom);
  const closed = snap === "closed";
  useEffect(() => {
    if (headOnly && asked !== "closed") setSnap("closed");
  }, [headOnly, asked, setSnap]);
  const askNotifyHere = useSetAtom(askNotifyHereAtom);
  useEffect(() => {
    if (closed) return setView("list");
    loadViews().catch(() => {});
    void askNotifyHere();
  }, [closed, setView, askNotifyHere]);
  const coarse = useCoarsePointer();
  useEffect(() => {
    if (closed || (document.activeElement && document.activeElement !== document.body)) return;
    focusViewStart(coarse);
  }, [view, closed, coarse]);
  return (
    <ZPit className="fw-pit" label={view === "list" ? "Chats" : TITLES[view]} snap={snap} onSnapChange={setSnap} detents={headOnly ? HEAD_ONLY : undefined} data={beside ? { "data-beside": "" } : undefined} head={head} tapTo="full" still={view === "list" && !searching}>
      {view !== "list" && (
        <h2 className="fw-pit-title">
          {snap === "full" && mark ? <img className="fw-head" alt="" src={mark} /> : <span className="fw-pit-glyph" aria-hidden="true">{view === "settings" ? <Gear /> : FACE[view]}</span>}
          {TITLES[view]}
        </h2>
      )}
      {view === "list" && <ChatPanel hold onGone={() => setSnap("closed")} />}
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
            <PitRow glyph="‹" label={beside ? "The chat" : "Chats"} name={beside ? "Back to the chat" : "Back to the chats"} className="fw-pit-back" onClick={() => setView("list")} />
          </PitList>
          <PitViewsLoaded key={view} view={view} />
        </div>
      )}
    </ZPit>
  );
}
