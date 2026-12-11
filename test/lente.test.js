'use strict';
const assert = require('node:assert/strict');
const lente = require('../assets/albero/lente.js');
const fixture = require('./fixtures/lente.json');

const near = (a, b) => Math.abs(a - b) < 1e-6;

for (const view of fixture.views) {
  const lens = lente.create({ floor: view.floor.x, ease: view.ease });
  lens.floor.y = view.floor.y;
  const w = lens.at(view);
  const cards = new Map(fixture.boxes.map(b => {
    const c = w.box(b);
    return [b.id, { ...c, left: c.x - c.half.x * c.s, right: c.x + c.half.x * c.s, top: c.y - c.half.y * c.s, bottom: c.y + c.half.y * c.s }];
  }));
  const laid = new Map(fixture.boxes.map(b => [b.id, b]));
  let moved = false;
  for (const [id, c] of cards) {
    const b = laid.get(id);
    if (!near(c.s, 1) || !near(c.x, b.x + b.width / 2) || !near(c.y, b.y + b.height / 2)) moved = true;
    assert.ok(c.s > 0 && c.s <= 1, `${view.name}: ${id} scales by ${c.s}`);
    for (const [other, d] of cards) {
      if (id >= other) continue;
      const apart = c.right <= d.left || d.right <= c.left || c.bottom <= d.top || d.bottom <= c.top;
      assert.ok(apart, `${view.name}: ${id} overlaps ${other}`);
    }
  }
  assert.equal(moved, view.bent, `${view.name}: the lens ${moved ? 'bends' : 'is flat'}`);
  assert.ok(Math.abs(cards.get(view.focusCard).s - view.focusScale) < 1e-3, `${view.name}: ${view.focusCard} at the focus scales by ${cards.get(view.focusCard).s}`);
  for (const stroke of fixture.strokes) {
    const pts = stroke.points.map(([x, y]) => {
      const p = { x, y }, tie = lente.anchor(p, fixture.boxes);
      return w.point(p, tie && { side: tie.side, warp: cards.get(tie.id) });
    });
    const from = cards.get(stroke.from), to = cards.get(stroke.to), first = pts[0], last = pts.at(-1);
    assert.ok(near(first.y, from.bottom) && first.x >= from.left && first.x <= from.right, `${view.name}: ${stroke.from}->${stroke.to} starts off its parent`);
    assert.ok(near(last.y, to.top) && last.x >= to.left && last.x <= to.right, `${view.name}: ${stroke.from}->${stroke.to} ends off its child`);
    for (let i = 1; i < pts.length; i++) {
      assert.ok(near(pts[i - 1].x, pts[i].x) || near(pts[i - 1].y, pts[i].y), `${view.name}: ${stroke.from}->${stroke.to} has a slanted segment`);
    }
  }
}
console.log(`lente: ${fixture.views.length} views ok`);
