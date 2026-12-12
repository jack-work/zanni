import { describe, expect, it } from "vitest";
import { SESSION_HEADER, mintSessionId, sessionHeaders, sessionId, sessionUrl } from "../../packages/react/src/jotai/telemetry/session";

const SHAPE = /^[A-Za-z0-9_-]{16}$/;

describe("session id", () => {
  it("is twelve random bytes as sixteen base64url characters, fresh each mint", () => {
    const a = mintSessionId();
    const b = mintSessionId();
    expect(a).toMatch(SHAPE);
    expect(b).toMatch(SHAPE);
    expect(a).not.toBe(b);
    expect(mintSessionId((bytes) => bytes.fill(0xfb))).toBe("-_v7-_v7-_v7-_v7");
  });

  it("is one id for the page and never touches storage", () => {
    expect(sessionId).toMatch(SHAPE);
    expect(sessionHeaders({ Accept: "x" })).toEqual({ Accept: "x", [SESSION_HEADER]: sessionId });
    expect(JSON.stringify(Object.entries(localStorage))).not.toContain(sessionId);
    expect(JSON.stringify(Object.entries(sessionStorage))).not.toContain(sessionId);
    expect(document.cookie).not.toContain(sessionId);
  });

  it("rides a socket url as ?session=, after any query", () => {
    expect(sessionUrl(new URL("wss://h/chat/rpc?token=1")).href).toBe("wss://h/chat/rpc?token=1&session=" + sessionId);
  });
});
