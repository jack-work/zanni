import { useAtomValue } from "jotai";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { PitList, PitRow } from "../../index";
import { narrowOutfits, orderOutfits } from "../lib/outfit-words";
import { usedOutfitsAtom } from "../state/outfits";
import { useOutfits } from "./outfits";

const NARROW_FROM = 9;

const ROW_PX = 44;

function bringRowsInSight(list: HTMLElement): void {
  const body = list.closest<HTMLElement>(".zr-sheet-body, .zr-pit-body");
  const rows = list.querySelector(".fw-outfit-rows");
  if (!body || !rows) return;
  const frame = body.getBoundingClientRect();
  if (rows.getBoundingClientRect().top + ROW_PX > frame.bottom) body.scrollTop += list.getBoundingClientRect().top - frame.top;
}

export interface OutfitListProps {
  label: string;
  action: string;
  worn: readonly string[];
  gone?: readonly string[];
  several?: boolean;
  noneIsDefault?: boolean;
  disabled?: boolean;
  glyph?: ReactNode;
  onPick: (name: string, isDefault: boolean) => void;
}

export function OutfitList({ label, action, worn, gone = [], several, noneIsDefault, disabled, glyph, onPick }: OutfitListProps) {
  const { names, byDefault, error } = useOutfits();
  const used = useAtomValue(usedOutfitsAtom);
  const [typed, setTyped] = useState("");
  const list = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (typed && list.current) bringRowsInSight(list.current);
  }, [typed]);
  const all = [...gone, byDefault || "default", ...orderOutfits(names ?? [], used).filter((n) => n !== (byDefault || "default"))];
  const narrows = all.length >= NARROW_FROM;
  const shown = narrows ? narrowOutfits(all, typed) : all;
  const rowOf = (n: string) => {
    const isGone = gone.includes(n);
    const isDefault = !isGone && n === (byDefault || "default");
    const on = worn.includes(n) || (isDefault && !!noneIsDefault && !worn.length);
    const place = several && worn.length > 1 && worn.includes(n) ? String(worn.indexOf(n) + 1) : "";
    return (
      <PitRow
        key={n}
        id={n}
        action={action}
        label={n}
        meta={place || (isGone ? "gone" : isDefault && n !== "default" ? "default" : "")}
        glyph={several ? (on ? "▸" : "") : glyph}
        disabled={disabled}
        {...(several ? { pressed: on } : { current: on })}
        onClick={() => onPick(n, isDefault)}
      />
    );
  };
  return (
    <div ref={list} className="fw-outfits">
      {narrows && (
        <input
          type="search"
          className="fw-narrow"
          aria-label="Narrow the outfits"
          placeholder={"Narrow " + all.length + " outfits"}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
      )}
      <div className="fw-outfit-rows">
        <PitList label={label}>{shown.map(rowOf)}</PitList>
        {names && !shown.length && <p className="fw-note">No outfit has that in its name.</p>}
        {!names && <p className="fw-note">{error ? "No outfit list: " + error : "Loading the outfits."}</p>}
      </div>
    </div>
  );
}
