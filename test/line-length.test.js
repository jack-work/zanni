'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const tool = path.join(__dirname, '..', 'bin', 'zanni-line-length');
const fixture = path.join(__dirname, 'fixtures', 'line-length.json');
const { cases } = JSON.parse(fs.readFileSync(fixture, 'utf8'));

let failures = 0;
for (const c of cases) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zanni-line-length-'));
  for (const [file, lines] of Object.entries(c.files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), lines.join('\n') + '\n');
  }
  const config = path.join(dir, 'config.json');
  fs.writeFileSync(config, JSON.stringify(c.config));
  const args = [tool, '--root', dir, '--config', config, ...(c.args || [])];
  const run = spawnSync(process.execPath, args, { encoding: 'utf8' });
  try {
    assert.equal(run.status, c.exit, run.stderr);
    assert.deepEqual(run.stdout.trimEnd().split('\n'), c.output);
    console.log('- ' + c.name);
  } catch (e) {
    failures++;
    console.log('FAIL ' + c.name + ': ' + e.message);
  }
  fs.rmSync(dir, { recursive: true, force: true });
}
if (failures) process.exit(1);
