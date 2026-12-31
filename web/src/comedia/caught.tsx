import { Component, type ReactNode } from "react";

export const wordsOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

interface CaughtProps {
  readonly what: string;
  readonly again: unknown;
  readonly onAgain?: () => void;
  readonly also?: ReactNode;
  readonly children: ReactNode;
}

interface CaughtState {
  readonly broke: string | undefined;
  readonly at: unknown;
}

export class Caught extends Component<CaughtProps, CaughtState> {
  override state: CaughtState = { broke: undefined, at: this.props.again };

  static getDerivedStateFromError(e: unknown): Partial<CaughtState> {
    return { broke: wordsOf(e) };
  }

  static getDerivedStateFromProps(
    { again }: CaughtProps,
    { broke, at }: CaughtState,
  ): Partial<CaughtState> | null {
    return again === at ? null : { at: again, ...(broke !== undefined && { broke: undefined }) };
  }

  override render() {
    if (this.state.broke === undefined) return this.props.children;
    const { what, also, onAgain = this.retry } = this.props;
    return <Broke what={what} why={this.state.broke} also={also} onAgain={onAgain} />;
  }

  private readonly retry = () => this.setState({ broke: undefined });
}

interface BrokeProps {
  readonly what: string;
  readonly why: string;
  readonly also?: ReactNode;
  readonly onAgain?: () => void;
}

export function Broke({ what, why, also, onAgain }: BrokeProps) {
  return (
    <div className="com-broke" role="alert">
      <p>{what + " could not be drawn."}</p>
      <p className="com-broke-why">{why}</p>
      {onAgain && (
        <button type="button" className="com-btn" onClick={onAgain}>
          Try again
        </button>
      )}
      {also}
    </div>
  );
}
