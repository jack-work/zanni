const a = require(require('path').resolve(process.argv[2])), b = require('../../assets/nodi/nodi.js');
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const toks = ['#', '# ', '## ', ' ', '  ', '\t', '`', '``', '```', '```js', '~~~', '~~~py', '**', '*', '_', '[', ']', '(', ')', '](', 'http://a.b/c', 'x', 'foo', '|', '-', '---', '|--|', '> ', '- ', '1. ', '\n', '\n', '\n\n', '#', '##', ' #', '\r', '\u2028', ':', '.', 'a b c'];
let n = 0, bad = 0;
const dump = (m, t, live) => { const bl = m.blocks(t, live); const sp = []; bl.forEach((x) => { if (x.text && x.kind !== 'code') sp.push(m.spans(x.text)); if (x.items) x.items.forEach((i) => sp.push(m.spans(i))); }); return JSON.stringify([bl, sp]); };
for (let i = 0; i < 60000; i++) {
  let t = ''; const len = 1 + Math.floor(rnd() * 30);
  for (let k = 0; k < len; k++) t += toks[Math.floor(rnd() * toks.length)];
  for (const live of [false, true]) {
    n++;
    const x = dump(a, t, live), y = dump(b, t, live);
    if (x !== y) { if (bad++ < 5) console.log('DIFF', JSON.stringify(t), live, '\n  old', x.slice(0, 200), '\n  new', y.slice(0, 200)); }
  }
}
console.log(n + ' comparisons, ' + bad + ' differ');
