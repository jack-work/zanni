import { describe, expect, it } from "vitest";
import { canonOf, charterRoleOf, pickCentral, queueFormOf, type CharterRole } from "../src/order/charter";

const A = (n: string): string => n.repeat(32).slice(0, 32);
const canon = canonOf([]);

const role = (id: string, name: string, target: string, chartered: Record<string, unknown>): CharterRole => {
  const made = charterRoleOf(id, name, "", { "role-name": name, "target-aria": target, chartered } as never, canon);
  if (!made) throw new Error("not chartered");
  return made;
};

const crown = role("@c0de0001", "Crown", A("1"), { seat: "king", root: "@c0de0001", "central-command": true });
const knight = role("@c0de0002", "Knight", A("2"), { seat: "knight", root: "@c0de0001" });
const lead = role("@c0de0003", "Lead", A("3"), { seat: "lead", root: "@c0de0001" });

describe("reading a role form", () => {
  it("is chartered only when it carries a chartered object", () => {
    expect(charterRoleOf("@r1", "R", "", { name: "R", queue: {} }, canon)).toBeUndefined();
    expect(charterRoleOf("@r1", "R", "", { chartered: "yes" }, canon)).toBeUndefined();
    expect(charterRoleOf("@r1", "R", "", { chartered: {} }, canon)?.chartered).toEqual({ root: "", central: false });
  });

  it("reads its root and whether it is a central command", () => {
    expect(knight.chartered).toEqual({ root: "@c0de0001", central: false });
    expect(crown.chartered.central).toBe(true);
  });

  it("takes the holder from target-aria, else the roster", () => {
    expect(charterRoleOf("@r1", "R", "roster-target", { chartered: {} }, canon)?.target).toBe("roster-target");
    expect(charterRoleOf("@r1", "R", "roster-target", { "target-aria": "own-target", chartered: {} }, canon)?.target).toBe("own-target");
  });

  it("resolves a short form id to the long id the daemon lists", () => {
    const c = canonOf(["@c0de0001c0de0001c0de0001c0de0001", "c0dee8c9c4b07703598f11c559b32f83"]);
    expect(c("@c0de0001")).toBe("c0de0001c0de0001c0de0001c0de0001");
    expect(c("c0dee8c9")).toBe("c0dee8c9c4b07703598f11c559b32f83");
    expect(c("@zzzzzzzz")).toBe("zzzzzzzz");
    expect(c("c0de")).toBe("c0de");
    const twice = canonOf(["abcdef01aaaa", "abcdef01bbbb"]);
    expect(twice("abcdef01")).toBe("abcdef01");
  });
});

describe("reading a queue form", () => {
  it("is a queue form only when chartered.kind says so, and never a role", () => {
    const form = { name: "Handoff", chartered: { kind: "queue-form", root: "@c0de0001", under: "@c0de0002" } };
    expect(queueFormOf("@c0de0101", "Handoff", form as never, canon)).toEqual({ id: "@c0de0101", name: "Handoff", root: "@c0de0001" });
    expect(charterRoleOf("@c0de0101", "Handoff", "", form as never, canon)).toBeUndefined();
    expect(queueFormOf("@r1", "R", { chartered: { seat: "king" } } as never, canon)).toBeUndefined();
    expect(queueFormOf("@r1", "R", { name: "R" } as never, canon)).toBeUndefined();
  });
});

describe("choosing the central command", () => {
  it("takes the central command that most roles name as their root", () => {
    const rival = role("@c0de0099", "Rival", A("9"), { root: "@c0de0099", "central-command": true });
    expect(pickCentral([rival, crown, knight, lead])?.name).toBe("Crown");
    expect(pickCentral([knight, lead])).toBeUndefined();
  });
});
