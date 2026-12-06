import { createStore, Provider } from "jotai";
import { createRoot } from "react-dom/client";
import type { AriaClient } from "figaro-forms/aria";
import "./order.css";
import { App } from "./app";
import { liveDoor } from "./door";
import { demoOn, demoPaused, issuesHash } from "./issues-route";
import { demoRootsAtom, demoRunnerAtom } from "./issues-state";
import { orderClientAtom } from "./state";

const host = document.getElementById("app");
if (!host) throw new Error("the order page needs #app");
const jotai = createStore();

async function door(): Promise<AriaClient> {
  if (!demoOn(window.location.search)) return liveDoor(host!);
  const { openDemoDoor } = await import("./issues-demo-door");
  const kit = await openDemoDoor({ paused: demoPaused(window.location.search) });
  jotai.set(demoRootsAtom, kit.roots);
  jotai.set(demoRunnerAtom, kit.runner);
  if (!window.location.hash.startsWith("#/issues")) window.history.replaceState(null, "", window.location.search + issuesHash());
  return kit.client;
}

jotai.set(orderClientAtom, await door());
host.replaceChildren();
createRoot(host).render(
  <Provider store={jotai}>
    <App />
  </Provider>,
);
