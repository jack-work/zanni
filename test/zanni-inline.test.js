'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const assets = path.join(root, 'assets');
const manifest = JSON.parse(fs.readFileSync(path.join(assets, 'manifest.json'), 'utf8'));
const { cases } = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'zanni-inline-requires.json'), 'utf8'));

let failures = 0;
for (const c of cases) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zanni-inline-'));
  const here = path.join(dir, 'assets');
  fs.mkdirSync(here);
  for (const entry of fs.readdirSync(assets)) if (entry !== 'manifest.json') fs.symlinkSync(path.join(assets, entry), path.join(here, entry));
  const edited = JSON.parse(JSON.stringify(manifest));
  for (const [name, requires] of Object.entries(c.requires)) edited.components[name].requires = requires;
  fs.writeFileSync(path.join(here, 'manifest.json'), JSON.stringify(edited));
  const page = path.join(dir, 'page.html');
  fs.writeFileSync(page, '<!doctype html><html><head></head><body>\n' + c.page.map((n) => manifest.components[n].marker).join('\n') + '\n</body></html>\n');
  const args = [path.join(root, 'bin', 'zanni-inline'), '--assets', here, ...c.components.flatMap((n) => ['-c', n]), 'page.html', '-o', 'out.html'];
  const run = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8' });
  try {
    if (c.exit) {
      assert.equal(run.status, c.exit, run.stderr);
      assert.equal(run.stderr.trim(), 'zanni-inline: ' + c.error);
      assert.ok(!fs.existsSync(path.join(dir, 'out.html')), 'nothing is written');
    } else {
      assert.equal(run.status, 0, run.stderr);
      const html = fs.readFileSync(path.join(dir, 'out.html'), 'utf8');
      assert.deepEqual([...html.matchAll(/<!-- zanni:([a-z0-9]+) begin/g)].map((m) => m[1]), c.blocks);
    }
    console.log('- ' + c.name);
  } catch (e) {
    failures++;
    console.log('FAIL ' + c.name + ': ' + e.message);
  }
  fs.rmSync(dir, { recursive: true, force: true });
}
if (failures) { console.log('zanni-inline requires: FAILED (' + failures + ')'); process.exit(1); }
console.log('zanni-inline requires: ' + cases.length + ' cases pass');
