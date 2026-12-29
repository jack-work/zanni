import { createStore, Provider } from "jotai";
import { createRoot } from "react-dom/client";
import "./order.css";
import "../look/wear";
import { App } from "./app";
import { liveEndpoint } from "./endpoint";
import { orderClientAtom } from "./state";

const host = document.getElementById("app");
if (!host) throw new Error("the order page needs #app");
const jotai = createStore();

jotai.set(orderClientAtom, await liveEndpoint(host));
host.replaceChildren();
createRoot(host).render(
  <Provider store={jotai}>
    <App />
  </Provider>,
);
