import { PitList, PitRow, glyphs } from "../../index";
import { useAtomValue } from "jotai";
import { useMemo, useState } from "react";
import { catalogOf, displayName, isWorn, modelFacts, providerStatus, wornOf, type ModelEntry, type ProviderListing, type Worn } from "../lib/models";
import { fmtTokens } from "../lib/status";
import { boundStateAtom, modelsStateAtom } from "../state/pit";

function ModelFacts({ m }: { m: ModelEntry }) {
  return (
    <dl className="fw-pit-state fw-model-facts">
      {modelFacts(m).map(([k, v]) => (
        <div key={k} className="fw-pit-fact">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function ProviderRows({ p, worn, now, open, onToggle }: { p: ProviderListing; worn: Worn; now: number; open: boolean; onToggle: () => void }) {
  const [shown, setShown] = useState("");
  const status = providerStatus(p, now);
  return (
    <>
      <PitRow
        glyph={glyphs["pit.models"]}
        label={p.provider}
        meta={String(p.models.length)}
        sub={p.error ? status + ": " + p.error : status}
        expanded={open}
        current={worn.provider === p.provider}
        action="provider"
        id={p.provider}
        className="fw-model-provider"
        onClick={onToggle}
      />
      {open &&
        p.models.map((m) => (
          <PitRow
            key={m.id}
            depth={1}
            label={m.id}
            sub={displayName(m)}
            meta={m.context ? fmtTokens(m.context) : ""}
            current={isWorn(worn, p.provider, m.id)}
            expanded={shown === m.id}
            detail={<ModelFacts m={m} />}
            action="model"
            id={p.provider + ":" + m.id}
            className="fw-model-row"
            onClick={() => setShown((s) => (s === m.id ? "" : m.id))}
          />
        ))}
    </>
  );
}

export function ModelsView() {
  const models = useAtomValue(modelsStateAtom);
  const bound = useAtomValue(boundStateAtom);
  const catalog = useMemo(() => catalogOf(models?.root), [models?.root]);
  const worn = wornOf(bound?.root);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(worn.provider ? [worn.provider] : []));
  const now = Date.now();
  const toggle = (name: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  if (!models) return <p className="fw-note">No store.</p>;
  return (
    <>
      {bound && (
        <dl className="fw-pit-state">
          <div className="fw-pit-fact" data-key="system.provider">
            <dt>Provider</dt>
            <dd>{worn.provider || (bound.ready ? "unset" : "…")}</dd>
          </div>
          <div className="fw-pit-fact" data-key="system.model">
            <dt>Model</dt>
            <dd>{worn.model || (bound.ready ? "unset" : "…")}</dd>
          </div>
        </dl>
      )}
      {catalog.length === 0 && <p className="fw-note">{models.error ? "No model catalog: " + models.error : models.ready ? "The catalog is empty." : "Loading the catalog."}</p>}
      <PitList label="Models" className="fw-models">
        {catalog.map((p) => (
          <ProviderRows key={p.provider} p={p} worn={worn} now={now} open={open.has(p.provider)} onToggle={() => toggle(p.provider)} />
        ))}
      </PitList>
    </>
  );
}
