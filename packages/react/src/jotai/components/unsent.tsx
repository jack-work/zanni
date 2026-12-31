import { clip, useSizeVar } from "../../index";
import { useAtomValue, useSetAtom } from "jotai";
import { useEffect, useRef } from "react";
import { idOfKey } from "../lib/outbox";
import { connectionLinkAtom } from "../state/link";
import { dropUnsentAtom, lineBackForAllAtom, sendUnsentAtom, settledElsewhereAtom, unsentHereAtom, type Unsent } from "../state/outbox";
import { clientAtom } from "../state/route";
import type { AriaClient } from "figaro-forms/aria";

export function SendAgain() {
  const client = useAtomValue(clientAtom);
  return client ? <WhenLineIsBack client={client} /> : null;
}

function WhenLineIsBack({ client }: { client: AriaClient }) {
  const live = useAtomValue(connectionLinkAtom(client)) === "live";
  const lineBack = useSetAtom(lineBackForAllAtom);
  const settledElsewhere = useSetAtom(settledElsewhereAtom);
  useEffect(() => {
    if (live) void lineBack();
  }, [live, lineBack]);
  useEffect(() => {
    const heard = (ev: StorageEvent) => {
      const id = idOfKey(ev.key);
      if (id && ev.newValue === null) settledElsewhere(id);
    };
    window.addEventListener("storage", heard);
    return () => window.removeEventListener("storage", heard);
  }, [settledElsewhere]);
  return null;
}

export function UnsentHere() {
  const messages = useAtomValue(unsentHereAtom);
  return messages.length ? <UnsentList messages={messages} /> : null;
}

function UnsentList({ messages }: { messages: readonly Unsent[] }) {
  const box = useRef<HTMLUListElement | null>(null);
  useSizeVar(box, "--fw-unsent-h");
  const send = useSetAtom(sendUnsentAtom);
  const drop = useSetAtom(dropUnsentAtom);
  return (
    <ul ref={box} className="fw-unsent" aria-label="Not sent yet">
      {messages.map((m) => (
        <li key={m.id} data-stand={m.stand}>
          <button type="button" className="fw-unsent-send" disabled={m.stand !== "unsent" || !!m.tapped} onClick={() => void send(m.id)}>
            <span className="fw-unsent-text">{clip(m.text)}</span>
            <span className="fw-unsent-word">{m.stand === "unsent" && !m.tapped ? "Not sent. Tap to send" : m.stand !== "going" ? "Waits for the line" : "Sending"}</span>
          </button>
          {m.stand !== "going" && (
            <button type="button" className="fw-unsent-drop" aria-label="Drop this message" title="Drop this message" onClick={() => drop(m.id)}>
              ×
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
