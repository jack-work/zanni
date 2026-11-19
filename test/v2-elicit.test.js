// zanni2: the pure parts of z2-elicit.js (norm, sort order). node test/v2-elicit.test.js
"use strict";
const assert = require("assert");
const path = require("path");
global.window = undefined;
require(path.join(__dirname, "..", "assets/v2/z2-elicit.js"));
const { norm, compare, _prKey } = globalThis.z2.elicit;

// norm: types, JSON-text arrays, unsafe links kept as text, option ids cleaned, defaults
const it = norm({ ask: "Cut **atlas** last?\nmore", severity: "HIGH", order: "3", links: '[{"label":"plan","url":"https://x.test/p"},{"label":"bad","url":"javascript:alert(1)"}]',
  snippets: [{ lang: "nix<script>", code: "a = 1;" }, { code: "" }], options: [{ id: "Atlas Last!", label: "atlas last", default: true }, "plain"], blob: { ref: "r", kind: "evil" } });
assert.strictEqual(it.title, "Cut atlas last?", "title falls back to the ask's first line, markup stripped");
assert.strictEqual(it.severity, "high");
assert.strictEqual(it.order, 3);
assert.strictEqual(it.status, "open");
assert.deepStrictEqual(it.links.map((l) => l.safe), [true, false], "javascript: is not a safe link");
assert.strictEqual(it.snippets.length, 1, "an empty snippet is dropped");
assert.strictEqual(it.snippets[0].lang, "nixscript", "lang is a bare name");
assert.deepStrictEqual(it.options.map((o) => o.id), ["atlaslast", "plain"]);
assert.strictEqual(it.options[0].default, true);
assert.strictEqual(it.blob.kind, "svg", "an unknown blob kind falls back to svg (an image, never script)");
assert.strictEqual(norm({ severity: "urgent" }).severity, "", "unknown severity is blank");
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
