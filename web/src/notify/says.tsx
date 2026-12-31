import { useAtom } from "jotai";
import { useEffect, useRef } from "react";
import { notifyCalls } from "./calls";
import { can, deviceName, subscribed } from "./phone";
import { isFresh, standingAtom, standingWords, type Standing } from "./state";

export function baseHere(): string {
  return document.getElementById("app")?.getAttribute("data-notify") || "notify/";
}

let reading: Promise<Standing> | undefined;

function readStanding(): Promise<Standing> {
  reading ??= Promise.all([notifyCalls(baseHere()).read(), subscribed()])
    .then(
      ([state, own]): Standing => ({ state, own, readAt: Date.now() }),
      (broke: unknown): Standing => ({ broke: (broke as Error).message }),
    )
    .finally(() => (reading = undefined));
  return reading;
}

export default function NotifySays() {
  const [standing, setStanding] = useAtom(standingAtom);
  const fresh = useRef(isFresh(standing));
  useEffect(() => {
    if (!fresh.current)
      void readStanding().then((read) => setStanding((was) => ({ ...was, ...read })));
  }, [setStanding]);
  return <>{standingWords(standing, can(), deviceName())}</>;
}
