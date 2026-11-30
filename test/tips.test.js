"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const { FakeNode } = require("./fake-dom.js");

globalThis.z2 = { relTime: "already here" };
require(path.join(__dirname, "..", "assets/tips/tips.js"));
const z2 = globalThis.z2;
assert.equal(z2.relTime, "already here", "tips joins an existing z2 namespace instead of replacing it");
["bind", "openAt", "setEnabled", "enabled", "silent", "leaveKey", "leaveGroup", "closeAll"].forEach(name =>
  assert.equal(typeof z2.tips({ mount: new FakeNode("div") })[name], "function", "z2.tips() still offers " + name));

function checkNoInlineStyle(node) {
  assert.equal(node.getAttribute("style"), null);
  node.children.forEach(checkNoInlineStyle);
}

let fakeNow = 1000;
let pendingRaf = null;
const mountBox = new FakeNode("div");
const tipCtl = z2.tips({
  lockDelay: 600,
  hoverIntent: 0,
  mount: mountBox,
  now: () => fakeNow,
  raf: fn => { pendingRaf = fn; return 1; },
  caf: () => { pendingRaf = null; }
});

const clamped = tipCtl._clampPosition({ left: 1240, top: 760, bottom: 785, right: 1270 }, 260, 140, 0);
assert.ok(clamped.left + 260 <= 1280 - 8, "clamped inside right viewport edge");
assert.ok(clamped.top >= 8 && clamped.top + 140 <= 800 - 8, "flipped above bottom viewport edge");

const entry0 = tipCtl.openAt({
  key: "bar-1",
  depth: 0,
  anchorRect: { left: 100, top: 100, bottom: 120, right: 140 },
  spec: { title: "Turn 14", body: "TTFT breakdown", kv: [["prefill", "220ms"]] }
});
assert.equal(entry0.locked, false);
assert.equal(entry0.node.dataset.locked, "false");
checkNoInlineStyle(entry0.node);

fakeNow = 1300;
if (pendingRaf) pendingRaf();
assert.equal(entry0.locked, false);
assert.equal(entry0.timerFill.getAttribute("width"), "100.0");

fakeNow = 1650;
if (pendingRaf) pendingRaf();
assert.equal(entry0.locked, true);
assert.equal(entry0.node.dataset.locked, "true");
assert.equal(entry0.timerFill.getAttribute("width"), "200");

const entry1 = tipCtl.openAt({
  key: "nested-prefill",
  depth: 1,
  anchorRect: { left: 140, top: 150, bottom: 168, right: 200 },
  spec: { title: "Prefill", body: "Headers to first token" }
});
assert.equal(tipCtl._stack.length, 2);
assert.equal(entry1.node.dataset.depth, "1");
checkNoInlineStyle(entry1.node);

tipCtl.closeAll();
assert.equal(tipCtl._stack.length, 0);

const sheet = {
  cssRules: [],
  insertRule(text, at) {
    this.cssRules.splice(at, 0, { selectorText: text.slice(0, text.indexOf(" {")), style: { setProperty() {} } });
    return at;
  }
};
global.document.styleSheets = [sheet];
const many = z2.tips({ hoverIntent: 0, mount: new FakeNode("div"), now: () => fakeNow, raf: () => 1, caf: () => {} });
for (let i = 0; i < 200; i++) {
  many.openAt({ key: "k" + i, depth: 0, anchorRect: { left: 10, top: 10, bottom: 30, right: 60 }, spec: { title: "t" + i } });
  many.closeAll();
}
assert.equal(sheet.cssRules.length, 1, "a tip slot is reused per depth: 200 tips leave one rule, not 200");
const plain = many.openAt({ key: "plain", depth: 0, anchorRect: { left: 10, top: 10, bottom: 30, right: 60 }, spec: { body: "no title" } });
assert.equal(plain.titleEl.hidden, true, "a tip with no title shows no stand-in heading");
assert.equal(plain.titleEl.textContent, "");
many.closeAll();
delete global.document.styleSheets;

console.log("tips.test: ok");
