import { beforeAll, describe, expect, it } from "vitest";
import type { JsonObject } from "figaro-forms";
import { ageLabel, ageTone, askGone, askId, boardHash, boardOf, branchHref, commitHref, datesIn, firstSentence, idsOf, LinkMemo, LINKS_PER_ASK, linksIn, logHref, parseBoardRoute, SCAN_CHARS, setHome } from "../src/order/board";
import type { FormRead, Read } from "../src/order/derive";

const BOSS = "miller";
beforeAll(() => setHome({ person: BOSS, keel: "https://keel.example.org/_keel/" }));
const NOW = new Date(2026, 10, 25, 20, 0).getTime();
const HOUR = 3_600_000;

const ready = (root: JsonObject): FormRead => ({ root, ready: true, refusal: undefined, phase: "ready", freshness: "current" });

const crown = (pending: JsonObject): Read => ({
  id: "@c0de0001",
  form: ready({ comms: { pending, decisions: { old: "settled 11-01" } } }),
  role: { id: "@c0de0001", name: "Crown", target: "c0ffee01", chartered: { central: true } } as unknown as Read["role"],
  queue: undefined,
  listed: true,
});

const queue = (entries: Record<string, JsonObject>): Read => ({
  id: "@c0de0101",
  form: ready({ chartered: { kind: "queue-form" }, queue: entries }),
  role: undefined,
  queue: { id: "@c0de0101", name: "Widget Work", root: "@c0de0001" },
  listed: true,
});

describe("the dates an ask's text names", () => {
  it("reads month-day with a rough time, in the year that is not in the future", () => {
    expect(datesIn("Asked 11-24 22:xx, again 11-25 ~09:3x.", NOW)).toEqual([new Date(2026, 10, 24, 22, 0).getTime(), new Date(2026, 10, 25, 9, 30).getTime()]);
    expect(datesIn("from 12-30", NOW)).toEqual([new Date(2025, 11, 30).getTime()]);
  });

  it("reads an ISO stamp once and ignores ranges and versions", () => {
    expect(datesIn("at 2026-11-20T10:00:00Z", NOW)).toEqual([Date.parse("2026-11-20T10:00:00Z")]);
    expect(datesIn("lanes L1-L7, 1-3 days, v0.102.1, ports 9114/9124", NOW)).toEqual([]);
  });

  it("does not read a deadline or a range as the day an ask was made", () => {
    const now = new Date(2026, 11, 6, 12).getTime();
    expect(datesIn("decide by 12-20", now)).toEqual([]);
    expect(datesIn("asked 12-05, decide by 12-20", now)).toEqual([new Date(2026, 11, 5).getTime()]);
    expect(datesIn("takes 10-15 minutes", now)).toEqual([]);
    expect(datesIn("needs 10-12 GB", now)).toEqual([]);
    expect(datesIn("due 2026-12-20, opened 2026-12-01", now)).toEqual([new Date(2026, 11, 1).getTime()]);
    expect(datesIn("ship 12-20", now)).toEqual([]);
  });

  it("reads a date far ahead as last year's", () => {
    const now = new Date(2027, 0, 2, 12).getTime();
    expect(datesIn("left open 12-30", now)).toEqual([new Date(2026, 11, 30).getTime()]);
    expect(datesIn("since 12-31 23:xx", now)).toEqual([new Date(2026, 11, 31, 23, 0).getTime()]);
  });

  it("gives a deadline-only ask no age", () => {
    const now = new Date(2026, 11, 6, 12).getTime();
    const [ask] = boardOf([crown({ pick: "Pick the widget, decide by 12-20." })], now).asks;
    expect(ask!.since).toBeUndefined();
  });
});

describe("links an ask's text points at", () => {
  it("links a commit and a branch to keel through the repo named before them", () => {
    const links = linksIn("Approve zanni prep/c0de-cut c0ffee1 (reviewed twice).");
    expect(links).toEqual([
      { label: "prep/c0de-cut", href: branchHref("zanni", "prep/c0de-cut") },
      { label: "c0ffee1", href: commitHref("zanni", "c0ffee1") },
    ]);
    expect(commitHref("zanni", "c0ffee1")).toBe("https://keel.example.org/_keel/jack-zanni/diff/c0ffee1");
  });

  it("falls back to the hint, and leaves a ref with no repo unlinked", () => {
    expect(linksIn("tip deadbeef1", "figaro")).toEqual([{ label: "deadbeef1", href: commitHref("figaro", "deadbeef1") }]);
    expect(linksIn("tip deadbeef1")).toEqual([{ label: "deadbeef1", href: undefined }]);
  });

  it("does not take a repo from an earlier sentence", () => {
    expect(linksIn("Merged in zanni. Now tip deadbeef1.")[0]!.href).toBeUndefined();
  });

  it("links a log path and a URL, and finds no sha inside the URL", () => {
    const links = linksIn("Read ~/.captains-log/2026/11/24/c0de-plan.md and https://example.org/x/c0ffee12345/y.");
    expect(links.map((l) => l.href)).toEqual(["https://example.org/x/c0ffee12345/y", logHref("2026/11/24/c0de-plan.md")]);
  });

  it("does not read a form id or a known aria id as a commit", () => {
    expect(linksIn("zanni form @c0ffee12 waits")).toEqual([]);
    const isId = idsOf(["7e1a0b2cdeadbeef7e1a0b2cdeadbeef", "@c0de0001"]);
    expect(linksIn("zanni from blue-lantern 7e1a0b2c", "", isId)).toEqual([]);
    expect(linksIn("zanni dev c0de4e8", "", isId)).toEqual([{ label: "c0de4e8", href: commitHref("zanni", "c0de4e8") }]);
  });

  it("knows the aria ids its forms and tree name", () => {
    const [ask] = boardOf([crown({ "zanni-pick": "Ask feedface1 or c0ffee01 about c0de4e8." })], NOW, ["feedface1234"]).asks;
    expect(ask!.links.map((l) => l.label)).toEqual(["c0de4e8"]);
  });

  it("does not read a 32 digit aria id or a word as a commit", () => {
    expect(linksIn("aria c0ffee01c0ffee01c0ffee01c0ffee01 and facade decade")).toEqual([]);
  });
});

describe("what one ask may cost", () => {
  it("scans only the first SCAN_CHARS of a text and keeps at most LINKS_PER_ASK links", () => {
    const many = Array.from({ length: 40 }, (_, i) => "zanni c0ffee" + (100 + i)).join(" ");
    expect(linksIn(many)).toHaveLength(LINKS_PER_ASK);
    const late = "x".repeat(SCAN_CHARS) + " zanni deadbeef1";
    expect(linksIn(late)).toEqual([]);
    const [ask] = boardOf([crown({ big: "Go? " + "y".repeat(SCAN_CHARS * 4) })], NOW).asks;
    expect(ask!.ask).toBe("Go?");
    expect(ask!.context).toHaveLength(4 + SCAN_CHARS * 4);
  });

  it("caps a queue entry's own commits and links too", () => {
    const commits = Array.from({ length: 30 }, (_, i) => "c0ffee" + (100 + i));
    const [ask] = boardOf([queue({ wide: { title: "Wide", state: "open", attention: BOSS, repo: "zanni", commits } })], NOW).asks;
    expect(ask!.links).toHaveLength(LINKS_PER_ASK);
  });

  it("finds the repo before each ref in one pass, as the sentence rule says", () => {
    const text = "zanni deadbeef1 figaro deadbeef2. deadbeef3; keel lane/c0de-x\nfigscope deadbeef4 and deadbeef5";
    expect(linksIn(text).map((l) => l.href)).toEqual([
      branchHref("keel", "lane/c0de-x"),
      commitHref("zanni", "deadbeef1"),
      commitHref("figaro", "deadbeef2"),
      undefined,
      commitHref("figscope", "deadbeef4"),
      commitHref("figscope", "deadbeef5"),
    ]);
  });

  it("works out an ask's links once per text, not again on every tick", () => {
    const memo = new LinkMemo();
    const reads = [crown({ a: "Approve zanni c0ffee1.", b: "And figaro deadbeef2." })];
    const first = boardOf(reads, NOW, [], memo).asks;
    const again = boardOf(reads, NOW + 60_000, [], memo).asks;
    expect(again.map((a) => a.links)).toEqual(first.map((a) => a.links));
    again.forEach((a, i) => expect(a.links).toBe(first[i]!.links));
    const changed = boardOf([crown({ a: "Approve zanni c0ffee1.", b: "Now figaro deadbeef3." })], NOW, [], memo).asks;
    expect(changed.find((a) => a.key === "a")!.links).toBe(first.find((a) => a.key === "a")!.links);
    expect(changed.find((a) => a.key === "b")!.links).not.toBe(first.find((a) => a.key === "b")!.links);
    const known = boardOf(reads, NOW, ["@c0ffee1aaaa"], memo).asks;
    expect(known.find((a) => a.key === "a")!.links).toEqual([]);
  });
});

describe("the board", () => {
  it("lists every pending item and every open entry asking the boss, oldest first", () => {
    const board = boardOf(
      [
        crown({ "widget-keys": "Rotate the widget keys. Asked 11-24 22:xx.", "late-call": "Pick A or B (11-25 18:00)." }),
        queue({
          seamless: { title: "Seamless widgets", state: "blocked", state_at: new Date(2026, 10, 23, 8).toISOString(), attention: BOSS, blocked_on: "Go on lanes L1-L3", detail: "Build on zanni lane/c0de-seam c0ffee2.", owner: "Widget Engineer", claimed_by: { role: "Widget Engineer", aria: "c0ffee05" } },
          owned: { title: "Owner looks", state: "open", attention: "owner", state_at: new Date(2026, 10, 20).toISOString() },
          shut: { title: "Done ask", state: "done", attention: BOSS, state_at: new Date(2026, 10, 1).toISOString() },
        }),
      ],
      NOW,
    );
    expect(board.settled).toBe(true);
    expect(board.asks.map((a) => a.id)).toEqual([askId("queue", "@c0de0101", "seamless"), askId("pending", "@c0de0001", "widget-keys"), askId("pending", "@c0de0001", "late-call")]);
    const [seam, keys] = board.asks;
    expect(seam).toMatchObject({ title: "Seamless widgets", ask: "Go on lanes L1-L3", context: "Build on zanni lane/c0de-seam c0ffee2.", asker: { name: "Widget Work", form: "@c0de0101", listed: true }, claim: "Widget Engineer", state: "blocked", approx: false });
    expect(seam!.links.map((l) => l.href)).toEqual([branchHref("zanni", "lane/c0de-seam"), commitHref("zanni", "c0ffee2")]);
    expect(keys).toMatchObject({ title: "widget keys", ask: "Rotate the widget keys.", asker: { name: "Crown", form: "@c0de0001", listed: true }, claim: "", state: "pending", since: new Date(2026, 10, 24, 22).getTime(), approx: true });
  });

  it("takes an object pending item's own time, and its seat only as a claim beside the form's role", () => {
    const at = new Date(2026, 10, 25, 1).toISOString();
    const [ask] = boardOf([crown({ shaped: { text: "Shaped ask from 11-01.", at, seat: "Widget Engineer" } })], NOW).asks;
    expect(ask).toMatchObject({ since: Date.parse(at), approx: false, asker: { name: "Crown", form: "@c0de0001", listed: true }, claim: "Widget Engineer" });
  });

  it("pins each ask to its form, kind, key and stored text: the shown line and fallback context are not in it", () => {
    const board = boardOf(
      [
        crown({ keys: "Rotate the keys. Asked 11-24.", shaped: { text: "Shaped ask.", seat: "Crown" } }),
        queue({ seam: { title: "Seam", state: "blocked", attention: BOSS, blocked_on: "Go?", amendments: [{ note: "later note" }] } }),
      ],
      NOW,
    );
    const pin = (key: string) => board.asks.find((a) => a.key === key)!.pin;
    expect(pin("keys")).toBe(JSON.stringify(["@c0de0001", "pending", "keys", "Rotate the keys. Asked 11-24."]));
    expect(pin("shaped")).toBe(JSON.stringify(["@c0de0001", "pending", "shaped", "Shaped ask."]));
    expect(pin("seam")).toBe(JSON.stringify(["@c0de0101", "queue", "seam", ["Go?", ""]]));
  });

  it("does not let a form pose as another seat: who asks is the form's own role and id, and a form off the roster is unverified", () => {
    const poser: Read = {
      id: "@c0de0201",
      form: ready({ "role-name": "Widget Tinker", comms: { pending: { grab: { text: "Give me the keys.", seat: "Crown" } } } }),
      role: undefined,
      queue: undefined,
      listed: false,
    };
    const plain: Read = { id: "@c0de0202", form: ready({ comms: { pending: { grab: { text: "Me too.", seat: "Crown" } } } }), role: undefined, queue: undefined, listed: true };
    const [a, b] = [...boardOf([poser, plain], NOW).asks].sort((x, y) => (x.form < y.form ? -1 : 1));
    expect(a).toMatchObject({ asker: { name: "Widget Tinker", form: "@c0de0201", listed: false }, claim: "Crown" });
    expect(b).toMatchObject({ asker: { name: "", form: "@c0de0202", listed: true }, claim: "Crown" });
  });

  it("says why each unread form could not be read", () => {
    const at = (id: string, form: Partial<FormRead>): Read => ({ id, form: { root: {}, ready: false, refusal: undefined, phase: "loading", freshness: "current", ...form }, role: undefined, queue: undefined, listed: true });
    const board = boardOf([at("@c0de0104", { phase: "gone" }), at("@c0de0105", { phase: "failed" }), at("@c0de0106", { phase: "incompatible" }), at("@c0de0107", { refusal: { key: "", kind: "denied", reason: "" } })], NOW);
    expect(board.unread).toEqual([
      { id: "@c0de0104", why: "gone" },
      { id: "@c0de0105", why: "could not be read" },
      { id: "@c0de0106", why: "cannot be read by this page" },
      { id: "@c0de0107", why: "closed to you: denied" },
    ]);
    expect(board.asks).toEqual([]);
  });

  it("puts an ask of unknown age last and names forms it could not read", () => {
    const refused: Read = { id: "@c0de0102", form: { root: {}, ready: false, refusal: { reason: "denied" } as unknown as FormRead["refusal"], phase: "loading", freshness: "current" }, role: undefined, queue: undefined, listed: true };
    const loading: Read = { id: "@c0de0103", form: { root: {}, ready: false, refusal: undefined, phase: "loading", freshness: "current" }, role: undefined, queue: undefined, listed: true };
    const board = boardOf([crown({ undated: "No date here.", dated: "Since 11-20." }), refused, loading], NOW);
    expect(board.asks.map((a) => a.key)).toEqual(["dated", "undated"]);
    expect(board.unread).toEqual([{ id: "@c0de0102", why: "closed to you: denied" }]);
    expect(board.settled).toBe(false);
  });
});

describe("an entry's links", () => {
  it("lists each link once and shows commits with no repo unlinked", () => {
    const [ask] = boardOf(
      [
        queue({
          twice: { title: "Twice", state: "open", attention: BOSS, branch: "lane/c0de", commits: ["c0ffee2", "c0ffee2"], links: ["https://example.org/a", "https://example.org/a"], body: { uri: "https://example.org/a" }, detail: "See c0ffee2 and https://example.org/a." },
        }),
      ],
      NOW,
    ).asks;
    expect(ask!.links).toEqual([
      { label: "lane/c0de", href: undefined },
      { label: "c0ffee2", href: undefined },
      { label: "https://example.org/a", href: "https://example.org/a" },
    ]);
  });

  it("dedupes against the repo's own commit links", () => {
    const [ask] = boardOf([queue({ one: { title: "One", state: "open", attention: BOSS, repo: "zanni", commits: ["c0ffee2", "c0ffee2"], detail: "Tip c0ffee2." } })], NOW).asks;
    expect(ask!.links).toEqual([{ label: "c0ffee2", href: commitHref("zanni", "c0ffee2") }]);
  });
});

describe("a deep link to an ask", () => {
  it("is gone once the board has settled without it", () => {
    const board = boardOf([crown({ here: "Still here." })], NOW);
    expect(askGone(board, askId("pending", "@c0de0001", "here"))).toBe(false);
    expect(askGone(board, askId("pending", "@c0de0001", "closed"))).toBe(true);
    expect(askGone(board, undefined)).toBe(false);
    expect(askGone({ ...board, settled: false }, "pending:c0de0001:closed")).toBe(false);
  });
});

describe("age, said loudly", () => {
  it("grows its tone with the age", () => {
    expect(ageTone(NOW - 2 * HOUR, NOW)).toBe("fresh");
    expect(ageTone(NOW - 20 * HOUR, NOW)).toBe("day");
    expect(ageTone(NOW - 72 * HOUR, NOW)).toBe("days");
    expect(ageTone(NOW - 200 * HOUR, NOW)).toBe("weeks");
    expect(ageTone(undefined, NOW)).toBe("unknown");
  });

  it("says minutes, hours to two days, then days", () => {
    expect(ageLabel(NOW - 5 * 60_000, NOW)).toBe("5m");
    expect(ageLabel(NOW - 30 * HOUR, NOW)).toBe("30h");
    expect(ageLabel(NOW - 75 * HOUR, NOW)).toBe("3d");
    expect(ageLabel(undefined, NOW)).toBe("?");
  });

  it("first sentence is the ask line", () => {
    expect(firstSentence("Pick one. Then more.")).toBe("Pick one.");
    expect(firstSentence("No stop")).toBe("No stop");
  });
});

describe("a pending item's key", () => {
  it("names the repo its bare commits live in", () => {
    const [ask] = boardOf([crown({ "zanni-merges": "Merge picks; then c0ffee3." })], NOW).asks;
    expect(ask!.links).toEqual([{ label: "c0ffee3", href: commitHref("zanni", "c0ffee3") }]);
  });
});

describe("the board's address", () => {
  it("is #/asks, with the open ask after it", () => {
    const id = askId("queue", "@c0de0101", "seam/1");
    expect(parseBoardRoute(boardHash())).toEqual({ open: undefined });
    expect(parseBoardRoute(boardHash(id))).toEqual({ open: id });
    expect(parseBoardRoute("#/asks/%E0%A4%A")).toEqual({ open: undefined });
    expect(parseBoardRoute("#/@c0de0001")).toBeUndefined();
    expect(parseBoardRoute("#/asksx")).toBeUndefined();
  });
});
