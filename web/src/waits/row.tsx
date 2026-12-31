import { PitRow } from "zanni-react";

export interface WaitingRowProps {
  readonly id: string;
  readonly title: string;
  readonly who: string;
  readonly when: string;
  readonly onClick: () => void;
}

export function WaitingRow({ id, title, who, when, onClick }: WaitingRowProps) {
  return (
    <PitRow
      id={id}
      action="question"
      className="wait-row"
      label={title}
      meta={when}
      sub={who ? who + " asks" : undefined}
      onClick={onClick}
    />
  );
}
