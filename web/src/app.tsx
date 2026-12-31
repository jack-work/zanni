import { useAtomValue, useSetAtom } from "jotai";
import { Suspense, lazy, useEffect, useSyncExternalStore } from "react";
import { useViewport } from "zanni-react";
import { ChatPanel, KeepChats } from "zanni-react/jotai/components/chat-panel";
import { Caught } from "./comedia/caught";
import { useDiagSwitch } from "./diag-switch";
import { endTap, fetchLeftTap } from "./tap";
import {
  AriaView, BoundPit, NewFigaro, attendedAtom, attendedRunningAtom, audioSessionAtom, bootAtom,
  strayInOrderAtom,
  besideAtom, chatHashAtom, clearTheWayAtom, pitSnapAtom,
  handsFreeAtom, handsFreeUsableAtom, inOrderAtom,
  landAtom, linkAtom, voiceAtom, routeAtom, routeKindAtom,
  SendAgain, SignedOut, StatusBar,
} from "zanni-react/jotai";

const Diag = lazy(() => import("./diag"));
const OrderPlace = lazy(() => import("./order-place"));

function Order() {
  const chat = useAtomValue(chatHashAtom);
  const back = <a href={chat}>Back to the chat</a>;
  return (
    <Caught what="Order" again={chat} onAgain={() => window.location.reload()} also={back}>
      <Suspense fallback={<p className="fw-note">Opening Order.</p>}>
        <OrderPlace />
      </Suspense>
    </Caught>
  );
}

function Beside() {
  const setSnap = useSetAtom(pitSnapAtom);
  return (
    <aside className="fw-beside" aria-label="Chats">
      <Caught what="The list of chats" again={window.location.hash}>
        <ChatPanel stays onGone={() => setSnap("closed")} />
      </Caught>
    </aside>
  );
}

function ListHint() {
  const beside = useAtomValue(besideAtom);
  return (
    <main className="fw-main" tabIndex={-1}>
      <h1 className="fw-h1">figaro web</h1>
      <p className="fw-note">
        {beside
          ? "Choose a chat from the list."
          : "Pull the drawer up and choose a chat."}
      </p>
    </main>
  );
}

function NoStore({ store }: { store: string }) {
  return (
    <main className="fw-main" tabIndex={-1}>
      <a className="fw-back" href="#/">
        Arias
      </a>
      <h1 className="fw-h1">figaro web</h1>
      <p className="fw-note">No such store: {store}</p>
    </main>
  );
}

export function App() {
  const link = useAtomValue(linkAtom);
  const kind = useAtomValue(routeKindAtom);
  const attended = useAtomValue(attendedAtom);
  const route = useAtomValue(routeAtom);
  const running = useAtomValue(attendedRunningAtom);
  const voice = useAtomValue(voiceAtom);
  const session = useAtomValue(audioSessionAtom);
  const hands = useAtomValue(handsFreeAtom);
  const usable = useAtomValue(handsFreeUsableAtom);
  const { landing, waits } = useAtomValue(bootAtom);
  const land = useSetAtom(landAtom);
  useEffect(() => {
    if (landing && link === "live") void land();
  }, [landing, link === "live"]);
  const home = useAtomValue(bootAtom).store;
  const clearTheWay = useSetAtom(clearTheWayAtom);
  useEffect(() => {
    if (link === "live") endTap();
    if (link !== "live" && link !== "signedout") return;
    const fetchLeft = () => fetchLeftTap(home, link === "live", clearTheWay);
    fetchLeft();
    document.addEventListener("visibilitychange", fetchLeft);
    return () => document.removeEventListener("visibilitychange", fetchLeft);
  }, [link, home, clearTheWay]);
  const order = useAtomValue(inOrderAtom);
  const stray = useAtomValue(strayInOrderAtom);
  const beside = useAtomValue(besideAtom);
  const keepChat = useSetAtom(chatHashAtom);
  useEffect(() => {
    if (order) keepChat();
    else if (attended && !stray) keepChat(window.location.hash);
  }, [attended, order, stray, keepChat]);
  const chat = useAtomValue(chatHashAtom);
  useEffect(() => {
    if (stray) window.location.replace(chat);
  }, [stray, chat]);
  useViewport();
  const [diag, setDiag] = useDiagSwitch();
  const phase = useSyncExternalStore(
    (fn) => session.subscribe(fn),
    () => session.phase(),
  );
  return (
    <div
      className="fw zr-shell"
      data-link={link}
      data-beside={beside ? "" : undefined}
      data-route={order ? "order" : kind}
      data-running={running ? "" : undefined}
      data-voice={voice ? "" : undefined}
      data-audio={phase}
      data-hands={hands.state}
      data-hands-usable={usable ? "" : undefined}
      data-hands-end={hands.end || undefined}
      data-hands-ends={hands.ends || undefined}
      data-hands-capture={
        hands.state === "off" || hands.state === "unsupported"
          ? undefined
          : hands.capture.capture === "zero" || hands.capture.gap === "mute"
            ? hands.capture.capture
            : hands.capture.gap
      }
    >
      <KeepChats />
      <SendAgain />
      {beside && <Beside />}
      <div className="fw-stand">
        {!order && <StatusBar />}
        <div className="fw-body">
          <div className="fw-pane">
            {order && (link === "signedout" ? <SignedOut /> : <Order />)}
            {attended ? (
              <div className="fw-chat" inert={order} data-behind={order ? "" : undefined}>
                <AriaView key={attended.store + "/" + attended.aria} attended={attended} />
              </div>
            ) : !order && (route?.aria ? <NoStore store={route.store} />
              : link === "signedout" ? <SignedOut /> : <ListHint />)}
          </div>
        </div>
        <NewFigaro />
        {(order || !attended) && <BoundPit />}
      </div>
      {waits && (
        <Suspense fallback={null}>
          <waits.Keep />
        </Suspense>
      )}
      {diag && (
        <Suspense fallback={null}>
          <Diag onClose={() => setDiag(false)} />
        </Suspense>
      )}
    </div>
  );
}
