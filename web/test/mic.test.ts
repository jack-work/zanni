import { describe, expect, it } from "vitest";
import { canRecord, micFault } from "zanni-react/speech";

describe("mic helpers", () => {
  it("can record only with getUserMedia and a streaming path", () => {
    const getUserMedia = () => Promise.reject(new Error("unused"));
    expect(canRecord({ devices: { getUserMedia }, streaming: true })).toBe(true);
    expect(canRecord({ devices: { getUserMedia }, streaming: false })).toBe(false);
    expect(canRecord({ devices: undefined, streaming: true })).toBe(false);
  });

  it("explains a refused or missing microphone without naming a control that is gone", () => {
    expect(micFault(Object.assign(new Error("x"), { name: "NotAllowedError" }))).toBe("Microphone blocked. Allow it for this site in the browser settings, then try again.");
    expect(micFault(Object.assign(new Error("x"), { name: "NotFoundError" }))).toBe("No microphone found.");
  });
});
