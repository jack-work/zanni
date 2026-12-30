import { useAtomValue, useSetAtom, useStore } from "jotai";
import { useEffect, useState } from "react";
import { chatHashAtom, clientAtom, routeFor, storeNameAtom, ORDER_HASH } from "zanni-react/jotai";
import { Comedia } from "./comedia/app";
import { frameAtom, hashAtom, orderClientAtom } from "./order/state";
import "./order-place.css";

export default function OrderPlace() {
  const store = useStore();
  const client = useAtomValue(clientAtom);
  const name = useAtomValue(storeNameAtom);
  const setClient = useSetAtom(orderClientAtom);
  useState(() => {
    store.set(orderClientAtom, client);
    store.set(hashAtom, window.location.hash);
    store.set(frameAtom, {
      base: ORDER_HASH,
      chatOf: (aria) => routeFor(name, aria),
      back: () => store.get(chatHashAtom),
    });
  });
  useEffect(() => setClient(client), [client, setClient]);
  return <Comedia />;
}
