import { describe, expect, it } from "vitest";
import { AudioSession } from "zanni-react/jotai";

function rig() {
  const types: string[] = [];
  const session = new AudioSession({ setType: (t) => types.push(t) });
  return { session, types };
}

describe("the audio session", () => {
  it("asks the platform for playback, so the ringer switch does not silence read-aloud", () => {
    const { session, types } = rig();
    session.apply();
    expect(types).toEqual(["playback"]);
  });

  it("reports playing while any clip is active", () => {
    const { session } = rig();
    expect(session.phase()).toBe("idle");
    session.clip("a", true);
    session.clip("b", true);
    expect(session.phase()).toBe("playing");
    session.clip("a", false);
    expect(session.phase()).toBe("playing");
    session.clip("b", false);
    expect(session.phase()).toBe("idle");
  });

  it("tells its listeners when a clip starts or stops, and not after they leave", () => {
    const { session } = rig();
    let n = 0;
    const off = session.subscribe(() => n++);
    session.clip("a", true);
    session.clip("a", true);
    off();
    session.clip("a", false);
    expect(n).toBe(1);
  });
});
