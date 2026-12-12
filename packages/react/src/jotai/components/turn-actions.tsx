import { ActionBar, Button, Glyph, glyphs } from "../../index";
import { useAtomValue, useSetAtom } from "jotai";
import { replayAtom } from "../state/audio";
import { handsFreeAtom, handsFreeLive } from "../state/hands-free";
import { composerAtom, forkAtom, keyOf } from "../state/composer";
import { linkAtom } from "../state/aria";
import { attendedAtom } from "../state/route";

export function TurnActions({ turn, playable }: { turn: number; playable: boolean }) {
  const at = useAtomValue(attendedAtom);
  const link = useAtomValue(linkAtom);
  const fork = useSetAtom(forkAtom);
  const replay = useSetAtom(replayAtom);
  const handsFree = handsFreeLive(useAtomValue(handsFreeAtom).state);
  const forking = useAtomValue(composerAtom(at ? keyOf(at.store, at.aria) : "")).forking;
  return (
    <ActionBar>
      {playable && (
        <Button variant="ghost" size="compact" className="fw-play fw-play-icon" aria-label="Play reply" title={handsFree ? "Hands-free speaks replies while it is on" : "Play reply"} disabled={handsFree} data-action="play" onClick={() => replay(turn)}>
          <Glyph glyph={glyphs["audio.play"]} />
        </Button>
      )}
      <Button variant="ghost" size="compact" className="fw-fork-here" disabled={link !== "live" || forking} onClick={() => void fork(turn)}>
        Fork here
      </Button>
    </ActionBar>
  );
}
