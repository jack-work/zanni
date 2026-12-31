import { createStore, Provider } from "jotai";
import { createRoot } from "react-dom/client";
import "./order.css";
import "../look/wear";
import { App } from "./app";
import { setHome } from "./board";
import { liveEndpoint } from "./endpoint";
import {
  answerUrlAtom,
  mapHrefAtom,
  moveUrlAtom,
  orderClientAtom,
  personAtom,
  placeUrlAtom,
} from "./state";

const host = document.getElementById("app");
if (!host) throw new Error("the order page needs #app");
const jotai = createStore();
jotai.set(answerUrlAtom, host.getAttribute("data-answer") ?? "");
jotai.set(placeUrlAtom, host.getAttribute("data-place") ?? "");
jotai.set(moveUrlAtom, host.getAttribute("data-move") ?? "");
const person = host.getAttribute("data-person");
if (person) {
  jotai.set(personAtom, person);
  setHome({ person });
}
const keel = host.getAttribute("data-keel");
if (keel !== null) setHome({ keel });
jotai.set(mapHrefAtom, host.getAttribute("data-map") ?? "");

jotai.set(orderClientAtom, await liveEndpoint(host));
host.replaceChildren();
createRoot(host).render(
  <Provider store={jotai}>
    <App />
  </Provider>,
);
