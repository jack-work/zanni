import { describe, expect, it } from "vitest";
import { canRecord, micFault, streamFault } from "zanni-react/jotai";

describe("mic helpers", () => {
  it("can record only with getUserMedia and a streaming path", () => {
    const getUserMedia = () => Promise.reject(new Error("unused"));
    expect(canRecord({ devices: { getUserMedia }, streaming: true })).toBe(true);
    expect(canRecord({ devices: { getUserMedia }, streaming: false })).toBe(false);
    expect(canRecord({ devices: undefined, streaming: true })).toBe(false);
  });

  it("explains faults and server codes", () => {
    expect(micFault(Object.assign(new Error("x"), { name: "NotAllowedError" }))).toContain("Microphone blocked");
    expect(micFault(Object.assign(new Error("x"), { name: "NotFoundError" }))).toBe("No microphone found.");
    expect(streamFault("too-long", "")).toBe("Stopped at the length limit.");
    expect(streamFault("weird", "boom")).toBe("Dictation failed: boom");
  });
});
