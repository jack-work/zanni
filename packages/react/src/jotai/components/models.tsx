import { Button, PitList, PitRow, glyphs } from "../../index";
import { RpcError } from "figaro-forms";
import { atom, useAtomValue } from "jotai";
import { useEffect, useMemo, useRef, useState } from "react";
import { PICK_METHOD, catalogOf, displayName, isWorn, modelFacts, pickParams, pickQuestion, pickRefused, pickUnanswered, pickWritten, providerStatus, whyNotOffered, wornOf, type ModelEntry, type ProviderListing, type Worn } from "../lib/models";
import { fmtTokens } from "../lib/status";
import { boundStateAtom, modelsStateAtom } from "../state/pit";
import { connectionLinkAtom } from "../state/link";
import { attendedAtom, clientAtom } from "../state/route";

const linkLiveAtom = atom((get) => {
  const client = get(clientAtom);
  return client ? get(connectionLinkAtom(client)) === "live" : false;
});

interface Pick {
  readonly live: boolean;
  readonly asking: boolean;
  readonly said: string;
  readonly onUse: (provider: string, model: string) => void;
  readonly onCancel: () => void;
}

function PickBar({ p, m, worn, pick }: { p: ProviderListing; m: ModelEntry; worn: Worn; pick: Pick }) {
  if (pick.said)
    return (
      <p className="fw-note fw-model-pick fw-model-said" role="status">
        {pick.said}
      </p>
    );
  const why = whyNotOffered(p, m, worn, pick.live);
  if (why) return <p className="fw-note fw-model-pick" data-offered="false">{why}</p>;
  return (
    <div className="fw-model-pick" data-offered="true" role="group" aria-label="Use this model">
      <p className="fw-model-pick-question">{pickQuestion(p.provider, m.id)}</p>
      <div className="fw-model-pick-buttons">
        <Button size="compact" variant="accent" className="fw-model-use" disabled={pick.asking} onClick={() => pick.onUse(p.provider, m.id)}>
          {pick.asking ? "Asking…" : "Use"}
        </Button>
        <Button size="compact" variant="quiet" className="fw-model-cancel" disabled={pick.asking} onClick={pick.onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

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

function ProviderRows({ p, worn, now, open, onToggle, shown, pick, onTap }: { p: ProviderListing; worn: Worn; now: number; open: boolean; onToggle: () => void; shown: string; pick: Pick | null; onTap: (key: string) => void }) {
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
            expanded={shown === p.provider + ":" + m.id}
            detail={
              <>
                <ModelFacts m={m} />
                {pick && <PickBar p={p} m={m} worn={worn} pick={pick} />}
              </>
            }
            action="model"
            id={p.provider + ":" + m.id}
            className="fw-model-row"
            onClick={() => onTap(p.provider + ":" + m.id)}
          />
        ))}
    </>
  );
}

export function ModelsView() {
  const models = useAtomValue(modelsStateAtom);
  const bound = useAtomValue(boundStateAtom);
  const attended = useAtomValue(attendedAtom);
  const live = useAtomValue(linkLiveAtom);
  const [shown, setShown] = useState("");
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState("");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);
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
  const use = (provider: string, model: string) => {
    if (!attended) return;
    setAsking(true);
    const { client, aria } = attended;
    const done = (text: string) => mounted.current && (setAsking(false), setSaid(text));
    client.connection.call(PICK_METHOD, pickParams(aria, provider, model)).then(
      () => done(pickWritten(provider, model)),
      (err: unknown) => {
        if (err instanceof RpcError) return done(pickRefused(err));
        client.connection.call<{ snapshot?: unknown }>("figaro.form", { figaro_id: aria }).then(
          (form) => done(pickUnanswered(err, provider, model, wornOf(form?.snapshot))),
          () => done(pickUnanswered(err, provider, model, undefined)),
        );
      },
    );
  };
  const pick: Pick | null = attended ? { live, asking, said, onUse: use, onCancel: () => setShown("") } : null;
  const tap = (key: string) => {
    if (asking) return;
    setSaid("");
    setShown((s) => (s === key ? "" : key));
  };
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
          <ProviderRows key={p.provider} p={p} worn={worn} now={now} open={open.has(p.provider)} onToggle={() => toggle(p.provider)} shown={shown} pick={pick} onTap={tap} />
        ))}
      </PitList>
    </>
  );
}
