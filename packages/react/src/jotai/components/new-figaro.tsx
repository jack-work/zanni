import { Button, PitList, PitRow, Sheet as ZSheet } from "../../index";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useLayoutEffect, useRef, useState } from "react";
import { goneWords, sortOutfits } from "../lib/outfit-words";
import { closeNewFigaroAtom, createFigaroAtom, newFigaroAtom, newFigaroDraftAtom, pickOutfitAtom } from "../state/new-figaro";
import { useOutfits } from "./outfits";
import { Shirt } from "./signs";

export function NewFigaro() {
  const state = useAtomValue(newFigaroAtom);
  const close = useSetAtom(closeNewFigaroAtom);
  return (
    <ZSheet open={state.open} onClose={() => close()} className="fw-sheet fw-new-sheet" label="New figaro" title="New figaro">
      <NewFigaroBody />
    </ZSheet>
  );
}

function OutfitChoice() {
  const { outfits, creating } = useAtomValue(newFigaroAtom);
  const pick = useSetAtom(pickOutfitAtom);
  const { names, byDefault, error } = useOutfits();
  const [open, setOpen] = useState(false);
  const { here, gone } = sortOutfits(outfits, names);
  const mark = (on: boolean) => (on ? "▸" : "");
  const list = (
    <div className="fw-outfit-choice">
      <PitList label="Outfits">
        <PitRow label="Default" meta={byDefault === "default" ? "" : byDefault} glyph={mark(!here.length)} action="pick-outfit" id="" pressed={!here.length} disabled={creating} onClick={() => pick("")} />
        {names
          ?.filter((n) => n !== byDefault || here.includes(n))
          .map((n) => (
            <PitRow key={n} label={n} meta={here.length > 1 && here.includes(n) ? String(here.indexOf(n) + 1) : ""} glyph={mark(here.includes(n))} action="pick-outfit" id={n} pressed={here.includes(n)} disabled={creating} onClick={() => pick(n)} />
          ))}
      </PitList>
      {!names && <p className="fw-note">{error ? "No outfit list: " + error : "Loading the outfits."}</p>}
    </div>
  );
  return (
    <>
      <PitList>
        <PitRow glyph={<Shirt />} label="Outfit" sub={here.join(", ") || "Default"} action="outfit-choice" expanded={open} detail={list} onClick={() => setOpen(!open)} />
      </PitList>
      {gone.length > 0 && (
        <p className="fw-note" role="status">
          {goneWords(gone)}
        </p>
      )}
    </>
  );
}

function NewFigaroBody() {
  const { creating, note, outfits, outfitRefused } = useAtomValue(newFigaroAtom);
  const create = useSetAtom(createFigaroAtom);
  const [text, setText] = useAtom(newFigaroDraftAtom);
  const foot = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const body = foot.current?.closest(".zr-sheet-body");
    if (note && body) body.scrollTop = body.scrollHeight;
  }, [note]);
  const submit = (ev: { preventDefault: () => void }) => {
    ev.preventDefault();
    void create({ text });
  };
  return (
    <form className="fw-new-form" onSubmit={submit}>
      <OutfitChoice />
      <label className="fw-field">
        <span className="fw-field-label">First message</span>
        <textarea data-autofocus value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="optional" readOnly={creating} />
      </label>
      <div ref={foot} className="fw-new-foot" onMouseDown={(ev) => ev.preventDefault()}>
        {note && (
          <p className="fw-note" role="alert">
            {note}
          </p>
        )}
        <div className="fw-new-actions">
          {outfitRefused && (
            <Button data-action="create-bare" onClick={() => void create({ text, bare: true })}>
              {outfits.length > 1 ? "Create without them" : "Create without it"}
            </Button>
          )}
          <Button type="submit" variant="accent" disabled={creating}>
            {creating ? "Creating" : "Create"}
          </Button>
        </div>
      </div>
    </form>
  );
}
