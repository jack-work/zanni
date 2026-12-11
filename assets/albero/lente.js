var lente = (function () {
  'use strict';

  function create(options = {}) {
    const flat = options.flat ?? .18, reach = options.reach ?? .06;
    const floor = { x: options.floor ?? .5, y: options.floor ?? .5 };
    function span(a, size, axis = 'x') {
      const r0 = flat * size, k = reach * size, t = a - r0, m = floor[axis];
      return t <= 0 ? a : r0 + m * t + (1 - m) * k * Math.log1p(t / k);
    }
    function bend(u, size, axis) { return u < 0 ? -span(-u, size, axis) : span(u, size, axis); }
    function at(view) {
      const { zoom, pan, focus } = view, size = Math.min(view.width, view.height);
      const x = v => (bend(pan.x + v * zoom - focus.x, size, 'x') + focus.x - pan.x) / zoom;
      const y = v => (bend(pan.y + v * zoom - focus.y, size, 'y') + focus.y - pan.y) / zoom;
      return warp(x, y);
    }
    return { at, span, floor };
  }

  function warp(x, y) {
    function box(b) {
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2, X = x(cx), Y = y(cy);
      const sx = Math.min(X - x(b.x), x(b.x + b.width) - X) / (b.width / 2);
      const sy = Math.min(Y - y(b.y), y(b.y + b.height) - Y) / (b.height / 2);
      return { x: X, y: Y, s: Math.min(1, sx, sy), half: { x: b.width / 2, y: b.height / 2 } };
    }
    function point(p, card) {
      if (!card) return { x: x(p.x), y: y(p.y) };
      const w = card.warp, hx = w.half.x * w.s, hy = w.half.y * w.s;
      const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
      if (card.side === 'top' || card.side === 'bottom') {
        return { x: clamp(x(p.x), w.x - hx, w.x + hx), y: w.y + (card.side === 'top' ? -hy : hy) };
      }
      return { x: w.x + (card.side === 'left' ? -hx : hx), y: clamp(y(p.y), w.y - hy, w.y + hy) };
    }
    return { x, y, box, point };
  }

  const flatWarp = warp(v => v, v => v);

  function sideOf(p, b, slack = 1) {
    const inX = p.x >= b.x - slack && p.x <= b.x + b.width + slack;
    const inY = p.y >= b.y - slack && p.y <= b.y + b.height + slack;
    if (inX && Math.abs(p.y - b.y) <= slack) return 'top';
    if (inX && Math.abs(p.y - b.y - b.height) <= slack) return 'bottom';
    if (inY && Math.abs(p.x - b.x) <= slack) return 'left';
    if (inY && Math.abs(p.x - b.x - b.width) <= slack) return 'right';
    return null;
  }

  function anchor(p, boxes) {
    for (const b of boxes) {
      const side = sideOf(p, b);
      if (side) return { id: b.id, side };
    }
    return null;
  }

  return { create, warp, flat: flatWarp, anchor, sideOf };
}());
if (typeof self !== 'undefined') {
  self.lente = lente;
  self.zanni = self.zanni || {};
  self.zanni.lente = lente;
}
if (typeof module === 'object' && module.exports) module.exports = lente;
