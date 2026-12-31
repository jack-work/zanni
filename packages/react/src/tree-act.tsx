import { useEffect, useId, useState } from "react";
import { Button } from "./button";
import { keepInput, keptInput } from "./tree-draft";
import type { TreeAction, TreeInput, TreeOutcome } from "./tree-source";

const FAILED: TreeOutcome = { ok: false, unsure: true, said: "It is not known whether that was written. The tree shows it when it was." };

export function ActForm({ action, act, draft }: { draft?: string; action: TreeAction | undefined; act: (action: TreeAction, input: TreeInput) => Promise<TreeOutcome> }) {
  const [last, setLast] = useState(action);
  const [before] = useState(() => keptInput(draft));
  const [choice, setChoice] = useState(before.choice);
  const [text, setText] = useState(before.text ?? "");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<TreeOutcome>();
  const [unsure, setUnsure] = useState(false);
  const field = useId();
  const sent = outcome?.ok === true;
  useEffect(() => keepInput(draft, sent ? {} : { choice, text }), [draft, sent, choice, text]);
  if (action && action !== last) setLast(action);
  const shown = action ?? last;
  if (!shown) return null;

  const choices = shown.choices ?? [];
  const chosen = choice !== undefined && choices.includes(choice) ? choice : undefined;
  const said = outcome && (
    <p className="zr-act-said" role="status" data-ok={outcome.ok}>
      {outcome.said}
    </p>
  );
  if (outcome?.ok) return <section className="zr-act">{said}</section>;
  const yours = [chosen, text.trim()].filter(Boolean).join(". ");
  if (!action && !busy) {
    if (!outcome && !choice && !text) return null;
    return (
      <section className="zr-act">
        {!unsure && said}
        <p className="zr-act-said" role="status">
          {unsure ? "This is closed now, perhaps by what you sent: " : "This can no longer be answered here."}
          {!unsure && yours && " Your answer was not sent: "}
          {yours}
        </p>
      </section>
    );
  }

  const ready = !busy && (chosen !== undefined || text.trim() !== "");
  const send = async () => {
    if (!ready) return;
    setBusy(true);
    setOutcome(undefined);
    const words = text.trim();
    const input = { ...(chosen !== undefined && { choice: chosen }), ...(words && { text: words }) };
    const got = await act(shown, input).catch(() => FAILED);
    setBusy(false);
    setOutcome(got);
    if (got.unsure) setUnsure(true);
  };

  return (
    <section className="zr-act" aria-label={shown.title}>
      {choices.length > 0 && (
        <div className="zr-act-choices" role="group" aria-label={shown.title}>
          {choices.map((c) => (
            <Button key={c} aria-pressed={c === chosen} disabled={busy} onClick={() => setChoice(c === chosen ? undefined : c)}>
              {c}
            </Button>
          ))}
        </div>
      )}
      <label className="zr-act-label" htmlFor={field}>
        {choices.length === 0 ? shown.title : chosen === undefined ? "Or in your own words" : "A word with it, if you like"}
      </label>
      <textarea id={field} className="zr-input" rows={choices.length === 0 ? 3 : 1} maxLength={shown.limit} value={text} disabled={busy} data-skip-autofocus="" onChange={(e) => setText(e.target.value)} />
      <Button variant="accent" className="zr-act-go" disabled={!ready} onClick={() => void send()}>
        {busy ? "Sending" : chosen === undefined ? shown.go : shown.go + ": " + chosen}
      </Button>
      {said}
    </section>
  );
}
