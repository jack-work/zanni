import { Button, PitList, PitRow, Sheet as ZSheet } from "../../index";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useLayoutEffect, useRef, useState } from "react";
import { goneWords, sortOutfits } from "../lib/outfit-words";
import { closeNewFigaroAtom, createFigaroAtom, newFigaroAtom, newFigaroDraftAtom, pickOutfitAtom } from "../state/new-figaro";
import { OutfitList } from "./outfit-list";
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
  const { names, byDefault } = useOutfits();
  const [open, setOpen] = useState(false);
  const { here, gone } = sortOutfits(outfits, names);
  const list = <OutfitList label="Outfits" action="pick-outfit" worn={here} several noneIsDefault disabled={creating} onPick={(n, isDefault) => pick(isDefault ? "" : n)} />;
  return (
    <>
      <PitList>
        <PitRow glyph={<Shirt />} label="Outfit" sub={here.join(", ") || byDefault || "default"} action="outfit-choice" expanded={open} detail={list} onClick={() => setOpen(!open)} />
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
