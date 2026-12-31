import { boundFormWriterOf } from "figaro-forms/aria";
import { refusalOf } from "figaro-forms/auth";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { PitList, PitRow } from "../../index";
import { refusalLine } from "../lib/form-edit";
import { catalogOf, wornOf } from "../lib/models";
import { EFFORT_KEY, valueAt } from "../lib/pit-rows";
import { boundStateAtom, modelsStateAtom } from "../state/pit";
import { attendedAtom } from "../state/route";

const COMMON = ["low", "medium", "high"];

export function EffortView() {
  const attended = useAtomValue(attendedAtom);
  const bound = useAtomValue(boundStateAtom);
  const models = useAtomValue(modelsStateAtom);
  const [said, setSaid] = useState("");
  if (!attended) return <p className="fw-note">No chat is open.</p>;
  const worn = wornOf(bound?.root);
  const now = valueAt(bound?.root, EFFORT_KEY);
  const model = catalogOf(models?.root).find((p) => p.provider === worn.provider)?.models.find((m) => m.id === worn.model);
  const offered = model?.efforts.length ? model.efforts : COMMON;
  const efforts = now && !offered.includes(now) ? [now, ...offered] : offered;
  const shut = refusalLine(EFFORT_KEY, refusalOf(bound?.access, EFFORT_KEY.split(".")));
  const choose = async (effort: string) => {
    setSaid("");
    try {
      const done = await boundFormWriterOf(attended.client, attended.aria).set(EFFORT_KEY, effort);
      setSaid(done.ok ? "From the next turn on." : refusalLine(EFFORT_KEY, done.refusal));
    } catch (err) {
      setSaid("Not changed: " + (err instanceof Error ? err.message : String(err)));
    }
  };
  return (
    <>
      <PitList label="Effort">
        {efforts.map((e) => (
          <PitRow key={e} id={e} action="effort-pick" label={e} current={e === now} disabled={shut !== ""} onClick={() => void choose(e)} />
        ))}
      </PitList>
      <p className="fw-note" role="status">
        {shut || said}
      </p>
    </>
  );
}
