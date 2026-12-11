'use strict';
const fs = require('fs');
const path = require('path');

const FACES = {
  display: [{ family: 'Jacquard 24', style: 'normal', weight: '400', file: 'jacquard-24.woff2' }],
  prose: [
    { family: 'Source Serif 4', style: 'normal', weight: '400 600', file: 'source-serif-4.woff2' },
    {
      family: 'Source Serif 4', style: 'italic', weight: '400', file: 'source-serif-4-italic.woff2',
    },
  ],
  mono: [{ family: 'VT323', style: 'normal', weight: '400', file: 'vt323.woff2' }],
  serif: [{ family: 'Alegreya', style: 'normal', weight: '400 900', file: 'alegreya.woff2' }],
};

function faces(list) {
  const names = (list || 'display,prose,mono').split(',').map((s) => s.trim()).filter(Boolean);
  for (const n of names) {
    if (!FACES[n]) {
      const have = Object.keys(FACES).join(', ');
      throw new Error('fontpack.faces: no face ' + n + ' (have: ' + have + ')');
    }
  }
  return names;
}

function defs(overrides = {}) {
  for (const k of Object.keys(overrides)) {
    if (k !== 'faces') throw new Error('fontpack has no knob ' + k + ' (have: faces)');
  }
  const rules = faces(overrides.faces).flatMap((n) => FACES[n]).map((f) => {
    const b64 = fs.readFileSync(path.join(__dirname, 'fonts', f.file)).toString('base64');
    return faceRule(f, 'data:font/woff2;base64,' + b64);
  });
  return '<style>\n' + rules.join('\n') + '\n</style>';
}

function faceRule(f, src) {
  return "@font-face { font-family: '" + f.family + "'; font-style: " + f.style +
    '; font-weight: ' + f.weight + "; font-display: swap; src: url(" + src + ") format('woff2'); }";
}

function stylesheet(base = 'fonts/') {
  return Object.values(FACES).flat().map((f) => faceRule(f, base + f.file)).join('\n') + '\n';
}

module.exports = { defs, stylesheet, FACES };

if (require.main === module) process.stdout.write(stylesheet(process.argv[2]));
