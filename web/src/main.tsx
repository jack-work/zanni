import { createStore, Provider } from "jotai";
import { lazy } from "react";
import { createRoot } from "react-dom/client";
import { webSocketDial } from "figaro-forms";
import { endpointUrl, edgeSession, sessionProbe } from "figaro-forms/auth";
import head from "../../assets/parla/figaro-head.png";
import "./styles/index.css";
import "./look/wear-kept";
import { LookSays, LookView } from "./look/view";
import { App } from "./app";
import { wordsOf } from "./host";
import { PatientSocket, mindLine } from "./line";
import { hereAsker, knownHere } from "./notify/here";
import { watchPhoneOnceLive } from "./phone/start";
import { addressWithoutTap, heedTaps, takeTap } from "./tap";
import {
  ORDER_HASH, TailClient, bootAtom, clearTheWayAtom, configureTraces, inOrder, linkAtom,
  sessionUrl, traceDial,
} from "zanni-react/jotai";

const host = document.getElementById("app");
if (!host) throw new Error("figaro web needs #app");
const {
  store, endpoint, otel, environment, notify, order, signOut,
  questions, answerUrl, ...ways
} = wordsOf(host);
takeTap(store);
if (!order && inOrder(location.hash)) {
  history.replaceState(null, "", location.pathname + location.search);
}
const edits = { replica: { conflicts: "refuse" as const } };
const client = new TailClient({
  dial: traceDial(webSocketDial({
    url: () => sessionUrl(endpointUrl(endpoint)),
    credential: edgeSession(),
    WebSocket: PatientSocket,
  })),
  pageBytes: 24000,
  ...edits,
  sessionRefused: sessionProbe(() => location.href.split("#")[0]!),
});
configureTraces(otel, environment);
const jotai = createStore();
jotai.set(bootAtom, {
  stores: { [store]: client },
  store,
  ...ways,
  mark: host.getAttribute("data-mark") || head,
  landing: window.location.hash === "",
  line: mindLine(client),
  look: { Says: LookSays, View: LookView },
  ...(signOut && {
    signOut: signOut + "?rd=" + encodeURIComponent(addressWithoutTap()),
  }),
  ...(questions && order && {
    waits: {
      person: questions,
      answerUrl,
      Keep: lazy(() => import("./waits/keep")),
    },
  }),
  ...(order && {
    order: {
      Count: lazy(() => import("./order-count")),
      placeOf: (aria: string) => [ORDER_HASH, "local", "all", aria, "focus"].join("/"),
    },
  }),
  ...(notify && {
    notify: {
      Says: lazy(() => import("./notify/says")),
      View: lazy(() => import("./notify/view")),
      known: knownHere(),
      ask: hereAsker(notify),
      ringsHere: () => import("./notify/silence").then((m) => m.ringsHere()),
      silenceHere: () => import("./notify/silence").then((m) => m.silenceHere()),
    },
  }),
});
host.replaceChildren();
const query = new URLSearchParams(location.search);
if (query.has("formula-demo")) {
  void import("./formula-demo").then(({ formulaDemo }) => formulaDemo(host));
} else if (query.has("speech")) {
  void import("./speech/main").then(({ speechPage }) => speechPage(host, sessionUrl));
} else {
  heedTaps(
    store,
    () => jotai.get(linkAtom) === "signedout",
    () => jotai.set(clearTheWayAtom),
  );
  if (otel) {
    watchPhoneOnceLive(
      () => jotai.get(linkAtom) === "live",
      (fn) => jotai.sub(linkAtom, fn),
    );
  }
  createRoot(host).render(
    <Provider store={jotai}>
      <App />
    </Provider>,
  );
}
