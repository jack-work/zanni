import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PitList, PitRow, glyphs, useDialog } from "../../index";
import { PIT_ROWS, type PitRowId } from "../lib/pit-rows";
import { bootAtom } from "../state/boot";
import { keyOf } from "../state/composer";
import { askHandsFreeOfferAtom, handsFreeAtom, handsFreeLive, handsFreeUsableAtom } from "../state/hands-free";
import { chatMenuAtom } from "../state/pit";
import type { Attended } from "../state/route";
import { useControls } from "./controls";
import { Bars, Chip, Lines, Shirt } from "./signs";

const SIGNS: Partial<Record<PitRowId, ReactNode>> = { models: <Chip />, outfits: <Shirt />, effort: <Bars />, state: <Lines /> };

export function ChatMenu({ attended, name }: { attended: Attended; name: string }) {
  const [open, setOpen] = useAtom(chatMenuAtom);
  useEffect(() => () => setOpen(false), [attended.aria, setOpen]);
  return open ? <Menu aria={attended.aria} target={keyOf(attended.store, attended.aria)} name={name} onClose={() => setOpen(false)} /> : null;
}

function Menu({ aria, target, name, onClose }: { aria: string; target: string; name: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement | null>(null);
  useDialog(box, onClose, { bodySelector: ".fw-menu" });
  const { meta, act, off, pressed } = useControls();
  const { order, audioUrl } = useAtomValue(bootAtom);
  const usable = useAtomValue(handsFreeUsableAtom);
  const talking = handsFreeLive(useAtomValue(handsFreeAtom).state);
  const [offered] = useState(usable || talking);
  const rows = PIT_ROWS.filter((r) => (r.id === "voice" ? audioUrl !== "" : r.id !== "hands-free" || offered || talking));
  const askOffer = useSetAtom(askHandsFreeOfferAtom);
  useEffect(() => askOffer(target), [askOffer, target]);
  const then = (deed: () => void) => () => {
    onClose();
    deed();
  };
  return (
    <>
      <div className="zr-scrim fw-menu-scrim" onClick={onClose} />
      <div ref={box} className="fw-menu" role="dialog" aria-modal="true" aria-label={"This chat: " + name}>
        <PitList label="This chat">
          {rows.map((r) => (
            <PitRow
              key={r.id}
              glyph={r.glyph ?? SIGNS[r.id]}
              label={r.label}
              meta={meta[r.id]}
              action={r.id}
              pressed={pressed(r.id)}
              disabled={off(r.id)}
              className={r.id === "voice" ? "fw-voice" : r.id === "hands-free" ? "fw-hands" : undefined}
              onClick={r.id === "voice" ? act.voice : then(act[r.id])}
            />
          ))}
          {order && (
            <PitRow
              glyph={glyphs["pit.troupe"]}
              label="Its place in Order"
              action="place"
              onClick={then(() => {
                window.location.hash = order.placeOf(aria);
              })}
            />
          )}
        </PitList>
      </div>
    </>
  );
}
