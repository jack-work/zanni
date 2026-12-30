import { createStore, Provider } from "jotai";
import { lazy } from "react";
import { createRoot } from "react-dom/client";
import { webSocketDial } from "figaro-forms";
import { endpointUrl, edgeSession, sessionProbe } from "figaro-forms/auth";
import head from "../../assets/parla/figaro-head.png";
import "./styles/index.css";
import "./look/wear";
import { App } from "./app";
import { hereAsker, knownHere } from "./notify/here";
import {
  ORDER_HASH, TailClient, bootAtom, configureTraces, sessionUrl, traceDial,
} from "zanni-react/jotai";

const host = document.getElementById("app");
if (!host) throw new Error("figaro web needs #app");
const store = host.getAttribute("data-store") || "local";
const endpoint = host.getAttribute("data-endpoint") || "rpc";
const edits = { replica: { conflicts: "refuse" as const } };
const client = new TailClient({
  dial: traceDial(webSocketDial({
    url: () => sessionUrl(endpointUrl(endpoint)),
    credential: edgeSession(),
  })),
  pageBytes: 24000,
  ...edits,
  sessionRefused: sessionProbe(() => location.href.split("#")[0]!),
});
configureTraces(host.getAttribute("data-otel") ?? "otel");
const notify = host.getAttribute("data-notify");
const jotai = createStore();
jotai.set(bootAtom, {
  stores: { [store]: client },
  store,
  audioUrl: host.getAttribute("data-audio") || "audio",
  sttUrl: host.getAttribute("data-stt") || "stt",
  attachUrl: host.getAttribute("data-attach") || "attach",
  pictureUrl: host.getAttribute("data-picture") || "picture",
  mark: host.getAttribute("data-mark") || head,
  landing: window.location.hash === "",
  order: {
    Count: lazy(() => import("./order-count")),
    placeOf: (aria) => [ORDER_HASH, "local", "all", aria, "focus"].join("/"),
  },
  ...(notify && {
    notify: {
      View: lazy(() => import("./notify/view")),
      known: knownHere(),
      ask: hereAsker(notify),
    },
  }),
});
host.replaceChildren();
const query = new URLSearchParams(location.search);
if (query.has("formula-demo")) {
  void import("./formula-demo").then(({ formulaDemo }) => formulaDemo(host));
} else if (query.has("speech")) {
  void import("./speech/main").then(({ speechPage }) => speechPage(host, sessionUrl));
} else createRoot(host).render(
  <Provider store={jotai}>
    <App />
  </Provider>,
);
