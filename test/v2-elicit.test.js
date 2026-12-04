// zanni2: the pure parts of z2-elicit.js (norm, sort order). node test/v2-elicit.test.js
"use strict";
const assert = require("assert");
const path = require("path");
global.window = undefined;
require(path.join(__dirname, "..", "assets/v2/z2-elicit.js"));
const { norm, compare, _prKey } = globalThis.z2.elicit;

// norm: types, JSON-text arrays, unsafe links kept as text, option ids cleaned, defaults
const it = norm({ ask: "Cut **atlas** last?\nmore", severity: "HIGH", order: "3", links: '[{"label":"plan","url":"https://x.test/p"},{"label":"bad","url":"javascript:alert(1)"}]',
  snippets: [{ lang: "nix<script>", code: "a = 1;" }, { code: "" }], options: [{ id: "Atlas Last!", label: "atlas last", default: true }, "plain"], blob: { "$blob": "r", kind: "evil" } });
assert.strictEqual(it.title, "Cut atlas last?", "title falls back to the ask's first line, markup stripped");
assert.strictEqual(it.severity, "high");
assert.strictEqual(it.order, 3);
assert.strictEqual(it.status, "open");
assert.deepStrictEqual(it.links.map((l) => l.safe), [true, false], "javascript: is not a safe link");
assert.strictEqual(it.snippets.length, 1, "an empty snippet is dropped");
assert.strictEqual(it.snippets[0].lang, "nixscript", "lang is a bare name");
assert.deepStrictEqual(it.options.map((o) => o.id), ["atlaslast", "plain"]);
assert.strictEqual(it.options[0].default, true);
assert.strictEqual(it.blobs[0].kind, "txt", "an unknown blob kind falls back to txt (shown as text, never script)");
assert.strictEqual(it.blobs[0].err, "bad-ref", "an unparseable ref is bad-ref before any fetch");
// blob refs (blob-refs design sec 1): $blob spelling only, 7-40 hex, no '..', a list allowed, bytes a number
const S40 = "c4390e94c508dd54cccd6c4164f713335bcba0f0";
const good = norm({ blob: { "$blob": `repo:notes/docs/elicit/a.md@${S40}`, kind: "md", bytes: "12", alt: "x" } }).blobs[0];
assert.deepStrictEqual([good.err, good.owner, good.repo, good.path, good.sha, good.bytes, good.kind], ["", "notes", "docs", "elicit/a.md", S40, 12, "md"]);
assert.strictEqual(norm({ blob: { "$blob": "repo:notes/docs/a.md@c4390e9" } }).blobs[0].err, "", "7 hex is read (refs already on forms)");
assert.strictEqual(norm({ blob: { "$blob": "repo:notes/docs/a.md@c439" } }).blobs[0].err, "bad-ref", "under 7 hex is bad-ref");
assert.strictEqual(norm({ blob: { "$blob": `repo:notes/docs/../x@${S40}` } }).blobs[0].err, "bad-ref", "'..' is bad-ref");
assert.strictEqual(norm({ blob: { ref: `repo:notes/docs/a.md@${S40}` } }).blobs.length, 0, "the old {ref} spelling is not read (one spelling)");
assert.strictEqual(norm({ blob: JSON.stringify([{ "$blob": `repo:o/r/p@${S40}` }, { "$blob": "repo:o/r/p@abcdef1" }]) }).blobs.length, 2, "a list (also as JSON text)");
assert.strictEqual(norm({ severity: "urgent" }).severity, "", "unknown severity is blank");
// prose blobs (11-19: an entity's prose sections are repository blobs): ask/context as {"$blob"}, kind md by default
{ const R = `repo:notes/docs/elicit/ask.md@${"c".repeat(40)}`;
  const pb = norm({ ask: { "$blob": R, alt: "the ask" }, context: JSON.stringify({ "$blob": R, kind: "svg" }) });
  assert.strictEqual(pb.ask, "", "a blob ask is not stringified into prose");
  assert.strictEqual(pb.askBlob.kind, "md", "a prose blob is md when it names no kind");
  assert.strictEqual(pb.askBlob.err, "", "a good prose ref has no error");
  assert.strictEqual(pb.title, "the ask", "the title falls back to the blob's alt");
  assert.strictEqual(pb.contextBlob.err, "bad-kind", "a picture is not prose (also from JSON text)");
  assert.strictEqual(norm({ ask: "{not json" }).ask, "{not json", "prose that starts with { stays prose");
  assert.strictEqual(norm({ ask: "x" }).askBlob, null, "plain prose has no blob"); }
// v1.1 (order 11-20): where, read/unread, no_default, recommended, evidence
const v11 = norm({ where: "  o/r#7,\n src/x.rs ", read: "", no_default: true, options: [{ id: "keep", recommended: true }, { id: "drop", default: true }, { id: "x", recommended: "yes" }],
  evidence: [{ quote: "log **x**", url: "https://x.test/log", source: "gate" }, { quote: "evil", url: "javascript:alert(1)" }, {}, "plain quote"] });
assert.strictEqual(v11.where, "o/r#7, src/x.rs", "where is one plain line (whitespace folded)");
assert.strictEqual(v11.unread, true, "an open question without read is unread");
assert.strictEqual(norm({ status: "open", read: "2026-11-20T03:00:00Z" }).unread, false, "read set: not unread");
assert.strictEqual(norm({ status: "answered" }).unread, false, "only an OPEN question can be unread");
assert.strictEqual(norm({ status: "open", elaborate: "why?", elaboration: "because" }).replied, true, "open with his elaborate answered: replied");
assert.strictEqual(norm({ status: "elaborate", elaborate: "why?" }).replied, false, "no elaboration yet: not replied");
assert.strictEqual(norm({ status: "answered", elaborate: "why?", elaboration: "because" }).replied, false, "answered: not replied");
assert.strictEqual(v11.noDefault, true);
assert.strictEqual(norm({ no_default: "true" }).noDefault, true, "no_default may arrive as text");
assert.strictEqual(norm({ no_default: 1 }).noDefault, false, "only true (or 'true') means no default");
// 12-04: an asker wrote default "no_default" (5 open questions); the page showed "If no answer: no_default" and a countdown
{ const a = norm({ default: "no_default" }), b = norm({ default: "no_default (needed by Tue 12-08)" }), c = norm({ default: "hold (no IcM write without the Boss)" }), d = norm({ default: "no_defaults_here: take A" });
  assert.deepStrictEqual([a.noDefault, a.default, a.noDefaultNote], [true, "", ""], "default 'no_default' means no default, nothing to show as the timeout action");
  assert.deepStrictEqual([b.noDefault, b.default, b.noDefaultNote], [true, "", "needed by Tue 12-08"], "the text after no_default is kept as a note");
  assert.deepStrictEqual([c.noDefault, c.default], [false, "hold (no IcM write without the Boss)"], "a real default stays a default");
  assert.deepStrictEqual([d.noDefault, d.default], [false, "no_defaults_here: take A"], "only the whole word no_default"); }
assert.deepStrictEqual(v11.options.map((o) => [o.id, o.recommended, o.default]), [["keep", true, false], ["drop", false, true], ["x", false, false]], "recommended only when true");
assert.deepStrictEqual(v11.evidence.map((e) => [e.quote, e.safe]), [["log **x**", true], ["evil", false], ["plain quote", false]], "evidence: javascript: is not safe; an empty entry is dropped; a string is a quote");
assert.strictEqual(norm(null).ask, "");

// compare: every key, blanks last in both directions, ties by order then since then id
const row = (id, o) => ({ id, item: norm(o), deadline: o.deadline == null ? null : o.deadline });
const rows = [
  row("a", { since: "2026-11-19T03:00:00Z", severity: "low", status: "answered", pr: "o/r#12", deadline: 3000 }),
  row("b", { since: "2026-11-19T01:00:00Z", severity: "blocker", status: "open", pr: "o/r#9" }),
  row("c", { since: "2026-11-19T02:00:00Z", status: "elaborate", order: 1, deadline: 1000 }),
];
const ids = (k) => rows.slice().sort(compare(k)).map((r) => r.id).join("");
assert.strictEqual(ids("since"), "bca");
assert.strictEqual(ids("-since"), "acb");
assert.strictEqual(ids("severity"), "bac", "blocker first, no severity last");
assert.strictEqual(ids("-severity"), "abc", "reversed, the blank stays last");
assert.strictEqual(ids("status"), "bca", "open, elaborate, answered");
assert.strictEqual(ids("expiry"), "cab", "soonest first, no deadline last");
assert.strictEqual(ids("pr"), "bac", "#9 before #12 (numbers by value), no PR last");
assert.strictEqual(ids("order"), "cba", "ordered first, then the rest by since");
assert.deepStrictEqual(_prKey("https://github.com/o/r/pull/7"), ["o/r", 7]);
console.log("v2-elicit: ok");
