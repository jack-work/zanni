import { Button, PitList, PitRow, glyphs, useCoarsePointer } from "../../index";
import { resolve, type Path } from "figaro-forms";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { useEffect, useState } from "react";
import { EFFORT_KEY, FORKED_FROM_KEY, valueAt } from "../lib/pit-rows";
import { PHASE_WORDS, labelOf } from "../lib/roster";
import { ModelsView } from "./models";
import { OlderArias } from "./older";
import { QueueView } from "./queue-view";
import { TopologyTree, FormTree } from "./tree-view";
import { FormField, NewField } from "./form-fields";
import { bootAtom } from "../state/boot";
import { turnsAtom, linkAtom } from "../state/aria";
import { composerAtom, forkAtom, keyOf } from "../state/composer";
import { openNewFigaroAtom } from "../state/new-figaro";
import { attendedFactsAtom, boundStateAtom, forkAtDraftAtom, pitSnapAtom, recentStateAtom, treeTakesFocusAtom } from "../state/pit";
import { attendedRowAtom, rosterAtom } from "../state/roster";
import { attendedAtom, clientAtom, goAtom, storeNameAtom } from "../state/route";
import type { PitView } from "../lib/pit-rows";
import { focusViewStart } from "../lib/pit-focus";

function StateView() {
  const [editing, setEditing] = useState<Path>();
  const link = useAtomValue(linkAtom);
  const store = useAtomValue(storeNameAtom);
  const attended = useAtomValue(attendedAtom);
  const own = useAtomValue(attendedFactsAtom);
  const bound = useAtomValue(boundStateAtom);
  const word = PHASE_WORDS[link] ?? "";
  const effort = valueAt(bound?.root, EFFORT_KEY);
  const from = valueAt(bound?.root, FORKED_FROM_KEY);
  const mantra = own?.mantra ?? valueAt(bound?.root, "mantra");
  const facts: [string, string, string?][] = [["Link", word], ["Store", store]];
  if (attended) facts.push(["Aria", attended.aria]);
  if (mantra) facts.push(["Mantra", mantra]);
  if (from) facts.push(["Fork of", from]);
  facts.push(["Effort", effort ?? (bound?.ready ? "unset" : "…"), EFFORT_KEY]);
  return (
    <>
      <dl className="fw-pit-state">
        {facts.map(([k, v, key]) => (
          <div key={k} className="fw-pit-fact" data-key={key}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {attended && editing === undefined && <FormTree root={bound?.root} autoFocus onEdit={(at) => setEditing(resolve(bound?.root, at))} />}
      {attended && editing && editing.length > 0 && <FormField client={attended.client} form={attended.aria} path={editing} onDone={() => setEditing(undefined)} />}
      {attended && editing?.length === 0 && <NewField client={attended.client} form={attended.aria} onDone={() => setEditing(undefined)} />}
      {bound?.error ? (
        <p className="fw-note">{"State is not available: " + bound.error}</p>
      ) : (
        attended &&
        editing === undefined && (
          <div className="fw-new-actions">
            <p className="fw-note">Tap a value, or c on it, to change it.</p>
            <Button variant="quiet" onClick={() => setEditing([])}>
              Set a key
            </Button>
          </div>
        )
      )}
    </>
  );
}

function ForkAtView() {
  const setSnap = useSetAtom(pitSnapAtom);
  const attended = useAtomValue(attendedAtom)!;
  const turns = useAtomValue(turnsAtom(attended.client, attended.aria));
  const link = useAtomValue(linkAtom);
  const forking = useAtomValue(composerAtom(keyOf(attended.store, attended.aria))).forking;
  const fork = useSetAtom(forkAtom);
  const last = Math.max(1, ...turns.map((t) => t.turn));
  const [turn, setTurn] = useState(String(last));
  const [text, setText] = useAtom(forkAtDraftAtom(keyOf(attended.store, attended.aria)));
  const n = Number.parseInt(turn, 10);
  const ok = Number.isInteger(n) && n >= 1 && n <= last;
  return (
    <form
      className="fw-new-form fw-forkat-form"
      onSubmit={(ev) => {
        ev.preventDefault();
        if (!ok) return;
        setSnap("closed");
        void fork({ turn: n, ...(text.trim() ? { text: text.trim() } : {}) }).then((done) => done.ok && setText(""));
      }}
    >
      <label className="fw-field">
        <span className="fw-field-label">Turn</span>
        <input data-autofocus inputMode="numeric" pattern="[0-9]*" value={turn} onChange={(e) => setTurn(e.target.value)} aria-invalid={!ok} />
      </label>
      <label className="fw-field">
        <span className="fw-field-label">First message</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="optional" />
      </label>
      <div className="fw-new-actions">
        <Button type="submit" variant="accent" disabled={!ok || link !== "live" || forking}>
          Fork at {ok ? n : "turn"}
        </Button>
      </div>
    </form>
  );
}

function TreeView() {
  const setSnap = useSetAtom(pitSnapAtom);
  const store = useStore();
  const [focus] = useState(() => store.get(treeTakesFocusAtom));
  useEffect(() => store.set(treeTakesFocusAtom, true), [store]);
  return <TopologyTree autoFocus={focus} onVisit={() => setSnap("closed")} />;
}

function RecentView() {
  const setSnap = useSetAtom(pitSnapAtom);
  const recent = useAtomValue(recentStateAtom);
  const attended = useAtomValue(attendedAtom);
  const store = useAtomValue(storeNameAtom);
  const go = useSetAtom(goAtom);
  const rows = useAtomValue(rosterAtom).rows;
  if (!recent) return <p className="fw-note">No store.</p>;
  return (
    <>
      {!recent.ready && recent.rows.length === 0 && <p className="fw-note">{recent.error ? "No recent list: " + recent.error : "Loading"}</p>}
      <PitList label="Recent">
        {recent.rows.map((r) => (
          <PitRow
            key={r.id}
            id={r.id}
            glyph={r.state === "active" ? glyphs["state.here"] : glyphs["state.idle"]}
            label={r.title || labelOf(rows.find((x) => x.id === r.id))}
            meta={r.state}
            current={attended?.aria === r.id}
            onClick={() => {
              setSnap("closed");
              go({ store, aria: r.id });
            }}
          />
        ))}
      </PitList>
      <OlderArias shown={new Set(recent.rows.map((r) => r.id))} more={recent.more} onVisit={() => setSnap("closed")} />
    </>
  );
}

interface OutfitsReply {
  default?: string;
  names?: string[];
  outfits?: { name: string; path?: string; origin?: string }[];
}

function OutfitsView() {
  const setSnap = useSetAtom(pitSnapAtom);
  const client = useAtomValue(clientAtom);
  const row = useAtomValue(attendedRowAtom);
  const bound = useAtomValue(boundStateAtom);
  const openNew = useSetAtom(openNewFigaroAtom);
  const [reply, setReply] = useState<OutfitsReply | undefined>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!client) return;
    let live = true;
    client.connection.call<OutfitsReply>("angelus.outfits", {}).then(
      (r) => live && setReply(r),
      (err: unknown) => live && setError(err instanceof Error && err.message ? err.message : "network"),
    );
    return () => {
      live = false;
    };
  }, [client]);
  const applied = row?.outfit_name || valueAt(bound?.root, "system.outfit");
  const names = reply?.outfits?.map((o) => o.name) ?? reply?.names ?? [];
  return (
    <>
      {applied && (
        <dl className="fw-pit-state">
          <div className="fw-pit-fact">
            <dt>Worn</dt>
            <dd>{applied}</dd>
          </div>
        </dl>
      )}
      {!reply && <p className="fw-note">{error ? "No outfit list: " + error : "Loading the outfits."}</p>}
      <PitList label="Outfits">
        {names.map((n) => (
          <PitRow
            key={n}
            glyph={glyphs["pit.models"]}
            label={n}
            meta={n === reply?.default ? "default" : ""}
            current={n === applied}
            action="outfit"
            id={n}
            onClick={() => {
              setSnap("closed");
              openNew(n);
            }}
          />
        ))}
      </PitList>
      {reply && <p className="fw-note">Tap an outfit to make a new figaro in it.</p>}
    </>
  );
}

export default function PitViews({ view }: { view: PitView }) {
  const { notify } = useAtomValue(bootAtom);
  const coarse = useCoarsePointer();
  useEffect(() => {
    const now = document.activeElement;
    if (!now || now === document.body || now.closest(".fw-pit-back")) focusViewStart(coarse);
  }, [view, coarse]);
  return (
    <>
      {view === "state" && <StateView />}
      {view === "fork-at" && <ForkAtView />}
      {view === "tree" && <TreeView />}
      {view === "recent" && <RecentView />}
      {view === "queue" && <QueueView />}
      {view === "models" && <ModelsView />}
      {view === "outfits" && <OutfitsView />}
      {view === "notify" && notify && <notify.View />}
    </>
  );
}
