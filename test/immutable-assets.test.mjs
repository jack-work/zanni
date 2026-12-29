import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

function changedAtSamePath(before, after) {
  return Object.keys(after).filter(key => key in before && before[key] !== after[key]);
}

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/immutable-assets.json', import.meta.url), 'utf8'));
for (const row of fixture) {
  assert.deepEqual(changedAtSamePath(row.before, row.after), row.collisions, row.name);
}

function inventory(root) {
  const result = {};
  function visit(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (entry.isFile()) {
        const key = path.relative(root, file).split(path.sep).join('/');
        result[key] = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      }
    }
  }
  visit(root);
  assert.ok(Object.keys(result).length > 0, `immutable asset inventory is empty: ${root}`);
  return result;
}

if (process.argv.length > 2) {
  const [current, ...previous] = process.argv.slice(2);
  assert.ok(previous.length, 'provide current and at least one previous immutable asset tree');
  const after = inventory(current);
  for (const root of previous) {
    const before = inventory(root);
    const collisions = changedAtSamePath(before, after);
    assert.deepEqual(collisions, [], `changed immutable assets retain public paths against ${root}`);
    console.log(`${root}: ${Object.keys(after).length} current assets, no changed bytes at old paths`);
  }
}
console.log('immutable assets: ok');
