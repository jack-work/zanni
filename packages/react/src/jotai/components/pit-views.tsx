import { Button, PitList, PitRow, glyphs, useCoarsePointer } from "../../index";
import { resolve, type Path } from "figaro-forms";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { useEffect, useState } from "react";
import { EFFORT_KEY, FORKED_FROM_KEY, valueAt } from "../lib/pit-rows";
import { PHASE_WORDS, labelOf } from "../lib/roster";
import { ControlStatus } from "./control-status";
import { EffortView } from "./effort";
import { ModelsView } from "./models";
import { OlderArias } from "./older";
import { useOutfits } from "./outfits";
import { QueueView } from "./queue-view";
import { SettingsView } from "./settings";
import { TopologyTree, FormTree } from "./tree-view";
import { FormField, NewField } from "./form-fields";
import { turnsAtom, linkAtom } from "../state/aria";
import { composerAtom, forkAtom, keyOf } from "../state/composer";
import { openNewFigaroAtom } from "../state/new-figaro";
import { attendedFactsAtom, boundStateAtom, forkAtDraftAtom, pitSnapAtom, recentStateAtom, treeTakesFocusAtom } from "../state/pit";
import { attendedRowAtom, rosterAtom } from "../state/roster";
import { attendedAtom, goAtom, storeNameAtom } from "../state/route";
import type { PitView } from "../lib/pit-rows";
import { focusViewStart } from "../lib/pit-focus";

function StateView() {
  const [editing, setEditing] = useState<Path>();
  const store = useAtomValue(storeNameAtom);
  const attended = useAtomValue(attendedAtom);
  const bound = useAtomValue(boundStateAtom);
  const effort = valueAt(bound?.root, EFFORT_KEY);
  const from = valueAt(bound?.root, FORKED_FROM_KEY);
  const facts: [string, string, string?][] = [["store", store]];
  if (from) facts.push(["fork of", from]);
  facts.push(["effort", effort ?? (bound?.ready ? "unset" : "…"), EFFORT_KEY]);
  return (
    <>
      {attended && <ControlStatus attended={attended} />}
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

function OutfitsView() {
  const setSnap = useSetAtom(pitSnapAtom);
  const row = useAtomValue(attendedRowAtom);
  const bound = useAtomValue(boundStateAtom);
  const openNew = useSetAtom(openNewFigaroAtom);
  const { names, byDefault, error } = useOutfits();
  const applied = row?.outfit_name || valueAt(bound?.root, "system.outfit");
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
      {!names && <p className="fw-note">{error ? "No outfit list: " + error : "Loading the outfits."}</p>}
      <PitList label="Outfits">
        {names?.map((n) => (
          <PitRow
            key={n}
            glyph={glyphs["pit.models"]}
            label={n}
            meta={n === byDefault ? "default" : ""}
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
      {names && <p className="fw-note">Tap an outfit to make a new figaro in it.</p>}
    </>
  );
}

export default function PitViews({ view }: { view: PitView }) {
  const coarse = useCoarsePointer();
  useEffect(() => {
    const now = document.activeElement;
    if (!now || now === document.body || now.closest(".fw-pit-back")) focusViewStart(coarse);
  }, [view, coarse]);
  return (
    <>
      {view === "state" && <StateView />}
      {view === "effort" && <EffortView />}
      {view === "fork-at" && <ForkAtView />}
      {view === "tree" && <TreeView />}
      {view === "queue" && <QueueView />}
      {view === "models" && <ModelsView />}
      {view === "outfits" && <OutfitsView />}
      {view === "settings" && <SettingsView />}
    </>
  );
}
