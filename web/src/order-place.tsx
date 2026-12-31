import { useAtomValue, useSetAtom, useStore } from "jotai";
import { useEffect, useState } from "react";
import { chatHashAtom, clientAtom, routeFor, storeNameAtom, ORDER_HASH } from "zanni-react/jotai";
import { Comedia } from "./comedia/app";
import {
  answerUrlAtom,
  frameAtom,
  hashAtom,
  moveUrlAtom,
  orderClientAtom,
  personAtom,
  placeUrlAtom,
} from "./order/state";
import "./order-place.css";

const FROM_HOST = [
  ["data-answer", answerUrlAtom],
  ["data-place", placeUrlAtom],
  ["data-move", moveUrlAtom],
  ["data-person", personAtom],
] as const;

export default function OrderPlace() {
  const store = useStore();
  const client = useAtomValue(clientAtom);
  const name = useAtomValue(storeNameAtom);
  const setClient = useSetAtom(orderClientAtom);
  useState(() => {
    store.set(orderClientAtom, client);
    store.set(hashAtom, window.location.hash);
    const host = document.getElementById("app");
    for (const [name, at] of FROM_HOST) {
      const said = host?.getAttribute(name);
      if (said) store.set(at, said);
    }
    store.set(frameAtom, {
      base: ORDER_HASH,
      chatOf: (aria) => routeFor(name, aria),
      back: () => store.get(chatHashAtom),
    });
  });
  useEffect(() => setClient(client), [client, setClient]);
  return <Comedia />;
}
