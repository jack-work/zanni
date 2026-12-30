"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const root = path.join(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "zanni-react-address-"));
const web = path.join(tmp, "web");
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/zanni-react-address.json"), "utf8"));

function bundle(files, version) {
  fs.rmSync(web, { recursive: true, force: true });
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(web, name)), { recursive: true });
    fs.writeFileSync(path.join(web, name), text);
  }
  const assets = path.join(tmp, "assets");
  fs.rmSync(assets, { recursive: true, force: true });
  for (const kept of ["katex", "parla"]) fs.cpSync(path.join(root, "assets", kept), path.join(assets, kept), { recursive: true });
  fs.writeFileSync(path.join(assets, "manifest.json"), JSON.stringify({ version }));
  const out = path.join(tmp, "out");
  execFileSync("node", [path.join(root, "bin/zanni-react-bundle"), out, web], { env: { ...process.env, ZANNI_ASSETS: assets } });
  const { paths } = JSON.parse(fs.readFileSync(path.join(out, "manifest.json"), "utf8"));
  for (const [name, at] of Object.entries(paths)) {
    assert.deepStrictEqual(fs.readdirSync(path.join(out, name)), [path.basename(at)], name + " holds only the directory the manifest names");
    assert.match(at, new RegExp("^" + name + "/" + version.replaceAll(".", "\\.") + "-[0-9a-f]{12}$"));
  }
  return paths;
}

try {
  const before = bundle(cases.files, cases.version);
  assert.deepStrictEqual(Object.keys(before).sort(), ["react", "react-jotai", "react-speech", "runtime"]);
  for (const row of cases.rows) {
    const after = bundle({ ...cases.files, ...row.write }, row.version || cases.version);
    assert.deepStrictEqual(Object.keys(before).filter((name) => before[name] !== after[name]).sort(), row.moves, row.name);
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log("zanni-react-address.test: ok");
