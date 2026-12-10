"use strict";
var tips = z2.tips({ storeKey: "zanni.tips.demo" });
tips.bind(document.getElementById("bound"), function () {
  return { title: "Bound", body: "Content built by a function when the tip opens.", kv: [["opened", new Date().toLocaleTimeString()]] };
});
document.getElementById("open").addEventListener("click", function (ev) {
  ev.stopPropagation();
  tips.openAt({
    key: "demo-open",
    anchor: ev.currentTarget,
    anchorRect: ev.currentTarget.getBoundingClientRect(),
    pin: true,
    spec: { title: "Opened from code", body: "openAt takes a spec with a title, a body, key/value rows and actions.", kv: [["depth", "0"], ["pinned", "yes"]], actions: [{ label: "Close", onClick: function () {} }] }
  });
});
var box = document.getElementById("enabled");
box.checked = tips.enabled();
box.addEventListener("change", function () { tips.setEnabled(box.checked); });
