'use strict';
const path = require('path');
const nodi = require(process.env.NODI || path.join(__dirname, '..', '..', 'assets', 'nodi', 'nodi.js'));

const CASES = {
  'bold-unclosed': (k) => '**a '.repeat(k),
  'link-open': (k) => '[a'.repeat(k),
  'href-open': (k) => '[a](b'.repeat(k),
  'fence-spaces': (k) => '``` ' + ' '.repeat(k * 4) + '`',
  'heading-spaces': (k) => '# a' + ' '.repeat(k * 4) + 'b',
  'heading-hashes': (k) => '# a' + ' #'.repeat(k * 2) + 'b',
  'ticks-ladder': (k) => { let s = ''; for (let i = 1; i <= Math.floor(Math.sqrt(k * 4)); i++) s += '`'.repeat(i) + 'a '; return s; },
  'ticks-unpaired': (k) => '`a '.repeat(k) + '``b ',
  'italic-unclosed': (k) => '*a '.repeat(k),
  'url-dots': (k) => 'http://' + '.'.repeat(k * 4),
  'url-many': (k) => 'http://. '.repeat(k),
  'table-open': (k) => '|a|\n|' + '-|'.repeat(k),
  'item-spaces': (k) => '-' + ' '.repeat(k * 4) + 'x',
  'quote-deep': (k) => '> '.repeat(k),
  'lines': (k) => 'line\n'.repeat(k),
  'items': (k) => '- item\n'.repeat(k),
  'fences-open': (k) => '```\n'.repeat(k),
  'tilde-ladder': (k) => '~~~\n```\n'.repeat(Math.floor(k / 2)),
  'ticks-run': (k) => 'x' + '`'.repeat(k * 16),
  'ticks-run-tail': (k) => '`'.repeat(k * 16) + 'x`',
  'delim-spaces': (k) => '|a|\n|-' + ' '.repeat(k * 8) + 'x',
  'delim-cells': (k) => '|a|\n|-' + '| - '.repeat(k) + ' '.repeat(k * 4) + 'x',
  'item-cr': (k) => '- ' + ' '.repeat(k * 8) + 'a\rb',
  'item-ls': (k) => '- ' + ' '.repeat(k * 8) + 'a\u2028b',
  'ordered-cr': (k) => '1. ' + ' '.repeat(k * 8) + 'a\rb',
  'bracket-run': (k) => '['.repeat(k * 25),
  'image-run': (k) => '!['.repeat(k * 12),
  'bold-megabyte': (k) => '**a '.repeat(k * 64),
  'href-megabyte': (k) => '[a](b'.repeat(k * 50)
};

function cpuMs(fn) {
  const t0 = process.cpuUsage();
  fn();
  const d = process.cpuUsage(t0);
  return (d.user + d.system) / 1000;
}

function parseAll(text, live) {
  const bl = nodi.blocks(text, live);
  bl.forEach((b) => {
    if (b.kind === 'code' || b.kind === 'hr') return;
    if (b.kind === 'table') { b.head.forEach((c) => nodi.spans(c)); b.rows.forEach((r) => r.forEach((c) => nodi.spans(c))); return; }
    if (b.items) { b.items.forEach((x) => nodi.spans(x)); return; }
    if (b.text) nodi.spans(b.text);
  });
}

const size = Number(process.argv[2] || 4000);
const budget = Number(process.argv[3] || 250);
const only = process.argv[4] || '';
const budgetEach = process.env.REDOS_JSON === '1';
const rows = [];
let bad = 0;
for (const [name, make] of Object.entries(CASES)) {
  if (only && only !== name) continue;
  const text = make(size);
  const ms = cpuMs(() => parseAll(text, false));
  const live = cpuMs(() => parseAll(text, true));
  const over = ms > budget || live > budget;
  if (over) bad++;
  rows.push({ name, bytes: text.length, cpuMs: Math.round(ms * 10) / 10, liveCpuMs: Math.round(live * 10) / 10, over });
}
if (budgetEach) console.log(JSON.stringify(rows));
else rows.forEach((r) => console.log((r.over ? 'SLOW ' : 'ok   ') + r.name.padEnd(16) + String(r.bytes).padStart(8) + ' B  ' + r.cpuMs + ' ms cpu  (live ' + r.liveCpuMs + ' ms)'));
console.log(bad + ' case(s) over ' + budget + ' ms cpu at size ' + size);
process.exit(bad ? 1 : 0);
