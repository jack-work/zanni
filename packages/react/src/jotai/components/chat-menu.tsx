import { useAtom, useAtomValue } from "jotai";
import { useEffect, useRef } from "react";
import { PitList, PitRow, glyphs, useDialog } from "../../index";
import { PIT_ROWS, type PitRowId } from "../lib/pit-rows";
import { bootAtom } from "../state/boot";
import { handsFreeAtom, handsFreeLive, handsFreeUsableAtom } from "../state/hands-free";
import { chatMenuAtom } from "../state/pit";
import type { Attended } from "../state/route";
import { useControls } from "./controls";

const OF_THIS_CHAT: readonly PitRowId[] = ["tail-fork", "fork-at", "hands-free", "queue", "models", "outfits", "state"];

export function ChatMenu({ attended, name }: { attended: Attended; name: string }) {
  const [open, setOpen] = useAtom(chatMenuAtom);
  useEffect(() => () => setOpen(false), [attended.aria, setOpen]);
  return open ? <Menu aria={attended.aria} name={name} onClose={() => setOpen(false)} /> : null;
}

function Menu({ aria, name, onClose }: { aria: string; name: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement | null>(null);
  useDialog(box, onClose, { bodySelector: ".fw-menu" });
  const { meta, act, off, pressed } = useControls();
  const { order } = useAtomValue(bootAtom);
  const usable = useAtomValue(handsFreeUsableAtom);
  const talking = handsFreeLive(useAtomValue(handsFreeAtom).state);
  const rows = OF_THIS_CHAT.filter((id) => id !== "hands-free" || usable || talking).flatMap((id) => PIT_ROWS.filter((r) => r.id === id));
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
              glyph={r.glyph}
              label={r.label}
              meta={meta[r.id]}
              action={r.id}
              pressed={pressed(r.id)}
              disabled={off(r.id)}
              onClick={then(act[r.id])}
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
