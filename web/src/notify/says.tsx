import { useAtom } from "jotai";
import { useEffect } from "react";
import { notifyCalls } from "./calls";
import { can, deviceName, subscribed } from "./phone";
import { standingAtom, standingWords } from "./state";

export function baseHere(): string {
  return document.getElementById("app")?.getAttribute("data-notify") || "notify/";
}

export default function NotifySays() {
  const [standing, setStanding] = useAtom(standingAtom);
  useEffect(() => {
    let live = true;
    Promise.all([notifyCalls(baseHere()).read(), subscribed()]).then(
      ([state, own]) => live && setStanding({ state, own }),
      (broke: unknown) =>
        live && setStanding((was) => ({ ...was, broke: (broke as Error).message })),
    );
    return () => {
      live = false;
    };
  }, [setStanding]);
  return <>{standingWords(standing, can(), deviceName())}</>;
}
