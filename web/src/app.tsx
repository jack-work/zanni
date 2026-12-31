import { useAtomValue, useSetAtom } from "jotai";
import { Suspense, lazy, useEffect, useSyncExternalStore } from "react";
import { useViewport } from "zanni-react";
import { Caught } from "./comedia/caught";
import { useDiagSwitch } from "./diag-switch";
import {
  AriaView, BoundPit, NewFigaro, attendedAtom, attendedRunningAtom, audioSessionAtom, bootAtom,
  chatHashAtom, strayInOrderAtom,
  handsFreeAtom, handsFreeUsableAtom, inOrderAtom,
  landAtom, linkAtom, voiceAtom, routeAtom, routeKindAtom,
  SignedOut, StatusBar,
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

function ListHint() {
  return (
    <main className="fw-main" tabIndex={-1}>
      <h1 className="fw-h1">figaro web</h1>
      <p className="fw-note">Open the controls and choose Tree to pick an aria.</p>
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
  const landing = useAtomValue(bootAtom).landing;
  const land = useSetAtom(landAtom);
  useEffect(() => {
    if (landing && link === "live") void land();
  }, [landing, link === "live"]);
  const order = useAtomValue(inOrderAtom);
  const stray = useAtomValue(strayInOrderAtom);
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
      {diag && (
        <Suspense fallback={null}>
          <Diag onClose={() => setDiag(false)} />
        </Suspense>
      )}
    </div>
  );
}
