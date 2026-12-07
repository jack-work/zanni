import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TurnView } from "zanni-react";
import type { TurnModel } from "zanni-react";

const turn = (over: Partial<TurnModel> = {}): TurnModel => ({ key: "t7", turn: 7, input: null, items: [], end: null, open: false, sealed: true, ...over });

const one = (m: TurnModel) =>
  render(
    <ol>
      <TurnView turn={m} speaking={null} fresh={false} />
    </ol>,
  ).container;

describe("a turn read by a screen reader", () => {
  it("is reached by heading navigation: its number is a level 2 heading under the aria's h1", () => {
    const h = one(turn()).querySelector(".nodi-turn-head h2");
    expect(h?.textContent).toBe("Turn 7");
  });
});
