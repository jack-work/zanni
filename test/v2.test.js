// zanni2: the pure parts of z2.js (sort keys and order) and the token check. node test/v2.test.js
"use strict";
const assert = require("assert");
const { execFileSync } = require("child_process");
const path = require("path");
global.window = undefined;
require(path.join(__dirname, "..", "assets/v2/z2.js"));
const { _cellKey: key, _compare: cmp } = globalThis.z2;
const td = (t, v) => ({ textContent: t, dataset: v == null ? {} : { v } });
assert.strictEqual(key(td("1,234")), 1234);
assert.strictEqual(key(td("—")), null);
assert.strictEqual(key(td("barr")), "barr");
assert.strictEqual(key(td("display", "7")), 7, "data-v wins over the text");
const vals = [3, null, 10, "b", 1, "a"];
const asc = vals.slice().sort((a, b) => cmp(a, b, 1));
assert.deepStrictEqual(asc, [1, 3, 10, "a", "b", null], "numbers, then text, blanks last");
const desc = vals.slice().sort((a, b) => cmp(a, b, -1));
assert.strictEqual(desc[desc.length - 1], null, "blanks stay last when descending");
// tokens: the generated files are current and every contrast rule passes...
execFileSync(path.join(__dirname, "..", "bin/z2-build"), ["--check"]);
// ...and the check is not a no-op: a failing token must make it exit non-zero (negative control on a temp copy)
const fs = require("fs"), os = require("os");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "z2-"));
fs.mkdirSync(path.join(tmp, "bin")); fs.mkdirSync(path.join(tmp, "assets/v2"), { recursive: true });
fs.cpSync(path.join(__dirname, "..", "assets/v2/tokens"), path.join(tmp, "assets/v2/tokens"), { recursive: true });
fs.copyFileSync(path.join(__dirname, "..", "bin/z2-build"), path.join(tmp, "bin/z2-build"));
const tokFile = (f) => path.join(tmp, "assets/v2/tokens", f);
const edit = (f, fn) => { const t = JSON.parse(fs.readFileSync(tokFile(f), "utf8")); fn(t); fs.writeFileSync(tokFile(f), JSON.stringify(t)); };
const build = (re) => { try { execFileSync("python3", [path.join(tmp, "bin/z2-build")], { stdio: "pipe" }); } catch (e) { return re.test(String(e.stderr)); } return false; };
const hex = (h) => ({ colorSpace: "srgb", components: [1, 2, 3].map((i) => parseInt(h.slice(2 * i - 1, 2 * i + 1), 16) / 255), hex: h });
edit("theme/band.tokens.json", (t) => { t.palette.light.muted.$value = hex("#B9A090"); }); // light muted far below 4.5:1
assert.ok(build(/CONTRAST FAIL band light muted/), "z2-build must refuse a token under AA, naming it");
edit("theme/band.tokens.json", (t) => { t.palette.light.muted.$value = hex("#694B3F"); });
edit("base.tokens.json", (t) => { t.control.hit.$value.value = 40; });
assert.ok(build(/control hit/), "z2-build must refuse a touch target under 44px, naming it");
edit("base.tokens.json", (t) => { t.control.hit.$value.value = 44; });
edit("scheme/dark.tokens.json", (t) => { t.color.ink.$value = "{palette.dark.nothing}"; });
assert.ok(build(/TOKEN ERROR alias to a missing token palette\.dark\.nothing/), "an alias to a missing token fails the build, naming it");
edit("scheme/dark.tokens.json", (t) => { t.color.ink.$value = "{palette.dark.ink}"; });
assert.ok(!build(/./), "the restored copy builds clean");
const pristine = path.join(__dirname, "fixtures/z2-token-values.json");
const cases = JSON.parse(fs.readFileSync(pristine, "utf8")).cases;
for (const c of cases) {
  fs.cpSync(path.join(__dirname, "..", "assets/v2/tokens"), path.join(tmp, "assets/v2/tokens"), { recursive: true });
  edit(c.file, (t) => { let o = t; for (const k of c.path.slice(0, -1)) o = o[k]; o[c.path[c.path.length - 1]] = c.value; });
  assert.ok(build(new RegExp("TOKEN ERROR .*" + c.error)), c.name);
}
fs.cpSync(path.join(__dirname, "..", "assets/v2/tokens"), path.join(tmp, "assets/v2/tokens"), { recursive: true });
edit("base.tokens.json", (t) => { t.radius["2"].$value.value = 5; t.color.$extensions["info.kelliher.zanni"].contrast.push({ tokens: ["inkk"], against: ["ground"], min: 4.5 }); });
assert.ok(build(/CONTRAST FAIL band light inkk \(no such colour role\)/), "a contrast rule that names no colour role fails, naming it");
edit("base.tokens.json", (t) => { t.color.$extensions["info.kelliher.zanni"].contrast.pop(); t.color.graph.ink.$value = hex("#150A0A"); });
assert.ok(build(/CONTRAST FAIL band light graph\.ink/), "the order graph's colours are held to the contrast law");
const control = fs.readFileSync(path.join(__dirname, "..", "assets/v2/z2-control.css"), "utf8");
assert.match(control, /@media \(pointer: coarse\)\s*\{\s*\.z2-control::after/, "the hit area is a coarse-pointer pseudo-element");
assert.doesNotMatch(control, /min-height:\s*44px/, "the visual size never carries the 44px");
console.log("v2.test: ok");
