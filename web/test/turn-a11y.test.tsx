import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TurnView } from "zanni-react";
import { TurnActions } from "zanni-react/jotai/components/turn-actions";
import type { TurnModel } from "zanni-react";

const turn = (over: Partial<TurnModel> = {}): TurnModel => ({ key: "t7", turn: 7, input: null, items: [], end: null, open: false, sealed: true, ...over });

const one = (m: TurnModel, fresh = false) =>
  render(
    <ol>
      <TurnView turn={m} speaking={null} fresh={fresh} />
    </ol>,
  ).container;

describe("a turn read by a screen reader", () => {
  it("is reached by heading navigation: its number is a level 2 heading under the aria's h1", () => {
    const h = one(turn()).querySelector(".nodi-turn-head h2");
    expect(h?.textContent).toBe("Turn 7");
  });

  it("announces a failure as an alert only on a turn that failed while attended, not each time an old one scrolls into the window", () => {
    const failed = turn({ end: { kind: "error", text: "the model refused" } });
    const old = one(failed).querySelector(".nodi-error")!;
    expect(old.textContent).toBe("Turn failed: the model refused");
    expect(old.getAttribute("role")).toBeNull();
    expect(one(failed, true).querySelector(".nodi-error")!.getAttribute("role")).toBe("alert");
  });

  it("names the head's play for what it plays: the reply alone when the turn has no inquiry", () => {
    const head = (inquiry: boolean) => render(<TurnActions turn={7} playable inquiry={inquiry} />).container.querySelector("[data-action='play']")!.getAttribute("aria-label");
    expect(head(true)).toBe("Play inquiry and reply");
    expect(head(false)).toBe("Play reply");
  });
});
