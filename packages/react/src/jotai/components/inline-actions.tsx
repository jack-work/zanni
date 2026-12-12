import { Button, Glyph, glyphs } from "../../index";
import { useAtomValue, useSetAtom } from "jotai";
import { replayAtom } from "../state/audio";
import { handsFreeAtom } from "../state/hands-free";
import { attendedAtom } from "../state/route";

export function InlineActions({ turn }: { turn: number }) {
  const at = useAtomValue(attendedAtom);
  const handsFree = useAtomValue(handsFreeAtom);
  const replay = useSetAtom(replayAtom);
  if (!at || handsFree) return null;
  return (
    <div className="fw-output-play">
      <Button variant="ghost" size="compact" className="fw-play fw-output-btn" data-action="play" aria-label="Play reply" title="Play reply" onClick={() => replay(turn)}>
        <Glyph glyph={glyphs["audio.play"]} />
      </Button>
    </div>
  );
}
