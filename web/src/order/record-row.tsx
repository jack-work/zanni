import type { TreeItem } from "zanni-react";
import type { Work } from "./drawn";

interface RecordRowProps {
  readonly item: TreeItem;
  readonly work: Work | undefined;
  readonly onPick: (id: string) => void;
}

export function RecordRow({ item, work, onPick }: RecordRowProps) {
  const who = work?.asked?.name;
  const open = item.face?.kind === "question" && !work?.closed;
  return (
    <button type="button" onClick={() => onPick(item.id)}>
      {who && <span>{who}</span>}
      {item.title}
      <span data-tone={item.state.tone}>{open ? "still open" : item.state.word}</span>
    </button>
  );
}
