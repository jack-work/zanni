import { glyphs, shortId } from "../../index";
import { ariaFactsAtom } from "figaro-forms/aria/jotai";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useEffect, useState, useSyncExternalStore } from "react";
import { EFFORT_KEY, valueAt } from "../lib/pit-rows";
import { PHASE_WORDS } from "../lib/roster";
import { PAUSE_GLYPH, STATUS_SPINNER, ctxLine, stateGlyph } from "../lib/status";
import { contextTokensAtom, endStateAtom, linkAtom, runningAtom, workAtom } from "../state/aria";
import { composerAtom, interruptAtom, keyOf } from "../state/composer";
import { boundStateAtom, chatMenuAtom, forkOfAtom, pitSnapAtom, treeStateAtom } from "../state/pit";
import { bootAtom } from "../state/boot";
import { attendedAtom, type Attended } from "../state/route";
import { ChatMenu } from "./chat-menu";

function StateGlyph({ link, running, failed, interrupted }: { link: string; running: boolean; failed: boolean; interrupted: boolean }) {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setFrame((f) => (f + 1) % STATUS_SPINNER.length), 80);
    return () => clearInterval(id);
  }, [running]);
  return <>{stateGlyph({ link, running, failed, interrupted, frame })}</>;
}

const never = () => () => {};
const no = () => false;

const SLOW_MS = 2000;

function useLasting(on: boolean): boolean {
  const [lasts, setLasts] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setLasts(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setLasts(false);
    };
  }, [on]);
  return on && lasts;
}

function LineWord({ link }: { link: string }) {
  const { line } = useAtomValue(bootAtom);
  const rests = useSyncExternalStore(line?.onRest ?? never, line?.rests ?? no);
  const slow = useLasting(link === "connecting" || link === "offline");
  if (rests && link !== "signedout") return <span className="fw-status-word" data-link="offline">Offline. Tap to retry</span>;
  if (slow) return <span className="fw-status-word" data-link="connecting">{PHASE_WORDS.connecting}</span>;
  if (link !== "signedout" && link !== "reconnecting") return null;
  return <span className="fw-status-word" data-link={link}>{PHASE_WORDS[link]}</span>;
}

function Bar({ attended }: { attended: Attended }) {
  const { client, aria, store } = attended;
  const link = useAtomValue(linkAtom);
  const running = useAtomValue(runningAtom(client, aria));
  const endState = useAtomValue(endStateAtom(client, aria));
  const context = useAtomValue(contextTokensAtom(client, aria));
  const tree = useAtomValue(treeStateAtom);
  const facts = useAtomValue(ariaFactsAtom(client, aria));
  const bound = useAtomValue(boundStateAtom);
  const forkOf = useAtomValue(forkOfAtom);
  const snap = useAtomValue(pitSnapAtom);
  const work = useAtomValue(workAtom(client, aria));
  const note = useAtomValue(composerAtom(keyOf(store, aria))).note;
  const interrupt = useSetAtom(interruptAtom);
  const [menu, setMenu] = useAtom(chatMenuAtom);
  const node = tree?.nodes.get(aria);
  const failed = endState === "failed";
  const interrupted = endState === "interrupted";
  const mantra = facts.mantra ?? valueAt(bound?.root, "mantra") ?? node?.mantra ?? "";
  const handle = node?.handle && node.handle !== mantra ? node.handle : shortId(aria);
  const used = node?.ctx ?? context;
  const ctx = ctxLine(used, node?.ctxLimit);
  const { order } = useAtomValue(bootAtom);
  const open = snap !== "closed";
  const line = note || (running ? work.verb : "");
  return (
    <>
      <header className="fw-status" data-link={link} data-state={running ? "running" : failed ? "error" : interrupted ? "interrupted" : "done"} data-effort={valueAt(bound?.root, EFFORT_KEY)} data-fork={forkOf ? "" : undefined} data-note={note ? "" : undefined}>
        {open && (
          <span className="fw-status-pit" aria-hidden="true">
            {glyphs["pit.form"]}
          </span>
        )}
        <span className="fw-status-glyph" role="img" aria-label={link === "live" ? (running ? "running" : "idle") : link}>
          <StateGlyph link={link} running={running} failed={failed} interrupted={interrupted} />
        </span>
        {forkOf && (
          <span className="fw-status-fork" title={"Fork of " + forkOf.name}>
            {glyphs.fork}
          </span>
        )}
        <button type="button" className="fw-status-name" aria-haspopup="dialog" aria-expanded={menu} aria-label={"This chat: " + (mantra || handle)} title="This chat" onClick={() => setMenu(!menu)}>
          <span className="fw-status-handle">{handle}</span>
          {!line && mantra && <span className="fw-status-mantra">{mantra}</span>}
          <span className="fw-status-caret" aria-hidden="true" />
        </button>
        <LineWord link={link} />
        {line && (
          <span className="fw-status-line" data-kind={note ? "note" : "running"} role="status">
            {line}
          </span>
        )}
        {running && link === "live" && (
          <button type="button" className="fw-status-stop" aria-label="Stop" title="Stop" onClick={() => void interrupt("keep")}>
            {PAUSE_GLYPH}
          </button>
        )}
        {ctx && <span className="fw-status-ctx">{ctx}</span>}
        {order && (
          <a className="fw-status-order" href={order.placeOf(aria)} aria-label="Show its place in Order" title="Its place in Order">
            {glyphs["pit.troupe"]}
          </a>
        )}
      </header>
      <ChatMenu attended={attended} name={mantra || handle} />
    </>
  );
}

export function StatusBar() {
  const attended = useAtomValue(attendedAtom);
  const link = useAtomValue(linkAtom);
  if (!attended)
    return (
      <header className="fw-status" data-link={link}>
        <span className="fw-status-glyph" role="img" aria-label={link}>
          {stateGlyph({ link, running: false, failed: false, frame: 0 })}
        </span>
        <LineWord link={link} />
      </header>
    );
  return <Bar attended={attended} />;
}
