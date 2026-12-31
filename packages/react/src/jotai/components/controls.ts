import { useAtomValue, useSetAtom } from "jotai";
import { EFFORT_KEY, valueAt, type PitRowId } from "../lib/pit-rows";
import { MODEL_KEY } from "../lib/models";
import { ORDER_HASH } from "../lib/route";
import { linkAtom } from "../state/aria";
import { toggleVoiceAtom, voiceAtom } from "../state/audio";
import { composerAtom, forkAtom, keyOf } from "../state/composer";
import { handsFreeAtom, handsFreeLive, handsFreeUsableAtom, toggleHandsFreeAtom } from "../state/hands-free";
import { openNewFigaroAtom } from "../state/new-figaro";
import { boundStateAtom, openPitViewAtom, pitSnapAtom, queueStateAtom, recentStateAtom, treeStateAtom } from "../state/pit";
import { attendedRowAtom } from "../state/roster";
import { attendedAtom } from "../state/route";

export interface Controls {
  readonly meta: Readonly<Partial<Record<PitRowId, string>>>;
  readonly act: Readonly<Record<PitRowId, () => void>>;
  readonly off: (id: PitRowId) => boolean;
  readonly pressed: (id: PitRowId) => boolean | undefined;
}

export function useControls(): Controls {
  const setSnap = useSetAtom(pitSnapAtom);
  const openView = useSetAtom(openPitViewAtom);
  const attended = useAtomValue(attendedAtom);
  const live = useAtomValue(linkAtom) === "live";
  const forking = useAtomValue(composerAtom(attended ? keyOf(attended.store, attended.aria) : "")).forking;
  const bound = useAtomValue(boundStateAtom);
  const tree = useAtomValue(treeStateAtom);
  const recent = useAtomValue(recentStateAtom);
  const queue = useAtomValue(queueStateAtom);
  const row = useAtomValue(attendedRowAtom);
  const voice = useAtomValue(voiceAtom);
  const toggleVoice = useSetAtom(toggleVoiceAtom);
  const handsFree = handsFreeLive(useAtomValue(handsFreeAtom).state);
  const usable = useAtomValue(handsFreeUsableAtom);
  const toggleHandsFree = useSetAtom(toggleHandsFreeAtom);
  const openNew = useSetAtom(openNewFigaroAtom);
  const fork = useSetAtom(forkAtom);
  const onChat = new Set<PitRowId>(["state", "fork-at", "outfits", "queue"]);
  return {
    meta: {
      state: valueAt(bound?.root, EFFORT_KEY) ?? "",
      tree: tree?.nodes.size ? String(tree.nodes.size) : "",
      recent: recent?.rows.length ? String(recent.rows.length) : "",
      queue: queue?.rows.length ? String(queue.rows.length) : "",
      models: valueAt(bound?.root, MODEL_KEY) ?? "",
      outfits: row?.outfit_name ?? "",
      voice: voice ? "on" : "off",
      "hands-free": handsFree ? "on" : "off",
    },
    act: {
      new: () => {
        setSnap("closed");
        openNew();
      },
      "tail-fork": () => {
        setSnap("closed");
        void fork(0);
      },
      order: () => {
        setSnap("closed");
        window.location.hash = ORDER_HASH;
      },
      state: () => openView("state"),
      "fork-at": () => openView("fork-at"),
      tree: () => openView("tree"),
      recent: () => openView("recent"),
      queue: () => openView("queue"),
      models: () => openView("models"),
      outfits: () => openView("outfits"),
      voice: () => toggleVoice(),
      "hands-free": () => toggleHandsFree(),
    },
    off: (id) => (id === "tail-fork" ? !attended || !live || forking : id === "hands-free" ? !handsFree && !usable : onChat.has(id) && !attended),
    pressed: (id) => (id === "voice" ? voice : id === "hands-free" ? handsFree : undefined),
  };
}
