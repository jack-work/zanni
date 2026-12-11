'use strict';
const assert = require('node:assert/strict');
const lente = require('../assets/albero/lente.js');
const fixture = require('./fixtures/lente.json');

const near = (a, b) => Math.abs(a - b) < 1e-6;
const segments = fixture.strokes.flatMap(s =>
  s.points.slice(1).map(([x2, y2], i) => ({ x1: s.points[i][0], y1: s.points[i][1], x2, y2 })));
const plan = lente.plan(fixture.boxes, fixture.units, segments);
const laid = new Map(fixture.boxes.map(b => [b.id, b]));

for (const view of fixture.views) {
  const lens = lente.create({ floor: view.floor.x, ease: view.ease });
  lens.floor.y = view.floor.y;
  const w = plan.bend(lens.at(view));
  const cards = new Map(fixture.boxes.map(b => {
    const c = w.box(b.id);
    return [b.id, { ...c, left: c.x - c.half.x * c.s, right: c.x + c.half.x * c.s, top: c.y - c.half.y * c.s, bottom: c.y + c.half.y * c.s }];
  }));
  let moved = false;
  for (const [id, c] of cards) {
    const b = laid.get(id);
    assert.ok(c.s > 0 && c.s <= 1 + 1e-9, `${view.name}: ${id} scales by ${c.s}`);
    if (!near(c.s, 1) || !near(c.x, b.x + b.width / 2) || !near(c.y, b.y + b.height / 2)) moved = true;
    for (const [other, d] of cards) {
      if (id >= other) continue;
      const apart = c.right <= d.left + 1e-9 || d.right <= c.left + 1e-9 || c.bottom <= d.top + 1e-9 || d.bottom <= c.top + 1e-9;
      assert.ok(apart, `${view.name}: ${id} overlaps ${other}`);
    }
  }
  assert.equal(moved, view.bent, `${view.name}: the lens ${moved ? 'bends' : 'is flat'}`);
  for (const unit of fixture.units) {
    const [first, ...rest] = unit.map(id => [laid.get(id), cards.get(id)]);
    for (const [b, c] of rest) {
      assert.ok(near(c.s, first[1].s), `${view.name}: ${b.id} scales apart from ${first[0].id}`);
      const want = (b.x - first[0].x) * first[1].s;
      assert.ok(near(c.x - first[1].x, want), `${view.name}: ${b.id} drifts from ${first[0].id}`);
    }
  }
  assert.ok(Math.abs(cards.get(view.focusCard).s - view.focusScale) < 1e-3, `${view.name}: ${view.focusCard} at the focus scales by ${cards.get(view.focusCard).s}`);
  for (const stroke of fixture.strokes) {
    const pts = w.path(stroke.points.map(([x, y]) => ({ x, y })));
    const from = cards.get(stroke.from), to = cards.get(stroke.to), first = pts[0], last = pts.at(-1);
    assert.ok(near(first.y, from.bottom) && first.x >= from.left && first.x <= from.right, `${view.name}: ${stroke.from}->${stroke.to} starts off its parent`);
    assert.ok(near(last.y, to.top) && last.x >= to.left && last.x <= to.right, `${view.name}: ${stroke.from}->${stroke.to} ends off its child`);
    for (let i = 1; i < pts.length; i++) {
      assert.ok(near(pts[i - 1].x, pts[i].x) || near(pts[i - 1].y, pts[i].y), `${view.name}: ${stroke.from}->${stroke.to} has a slanted segment`);
    }
  }
}
console.log(`lente: ${fixture.views.length} views ok`);
