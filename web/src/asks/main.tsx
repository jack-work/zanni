import { createStore, Provider, useAtomValue } from "jotai";
import { createRoot } from "react-dom/client";
import "../order/order.css";
import { homeIn, parseBoardRoute } from "../order/board";
import { BoardPage } from "../order/board-page";
import { liveEndpoint } from "../order/endpoint";
import { hashAtom, orderClientAtom, orderHomeAtom } from "../order/state";

const host = document.getElementById("app");
if (!host) throw new Error("the asks page needs #app");
homeIn(host);
const jotai = createStore();
jotai.set(orderHomeAtom, "../");
jotai.set(orderClientAtom, liveEndpoint(host));

function AsksApp() {
  const route = parseBoardRoute(useAtomValue(hashAtom));
  return <BoardPage open={route?.open} />;
}

host.replaceChildren();
createRoot(host).render(
  <Provider store={jotai}>
    <AsksApp />
  </Provider>,
);
