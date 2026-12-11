var lente = (function () {
  'use strict';

  function create(options = {}) {
    const flat = options.flat ?? .18, reach = options.reach ?? .06, ease = options.ease || null;
    const floor = { x: options.floor ?? .5, y: options.floor ?? .5 };
    function weight(zoom) {
      if (!ease || zoom === undefined) return 1;
      return Math.min(1, Math.max(0, (ease.to - zoom) / (ease.to - ease.from)));
    }
    function bent(a, size, axis, r0 = flat * size) {
      const k = reach * size, t = a - r0, m = floor[axis];
      return t <= 0 ? a : r0 + m * t + (1 - m) * k * Math.log1p(t / k);
    }
    function blend(a, size, axis, w, r0) {
      return w === 1 ? bent(a, size, axis, r0) : w * bent(a, size, axis, r0) + (1 - w) * a;
    }
    function span(a, size, axis = 'x', zoom) { return blend(a, size, axis, weight(zoom)); }
    function at(view) {
      const { zoom, pan, focus, keep } = view, size = Math.min(view.width, view.height);
      const w = view.weight ?? weight(zoom);
      const bend = (u, axis) => {
        const r0 = keep ? keep[axis][u < 0 ? 0 : 1] : undefined;
        return u < 0 ? -blend(-u, size, axis, w, r0) : blend(u, size, axis, w, r0);
      };
      const x = v => (bend(pan.x + v * zoom - focus.x, 'x') + focus.x - pan.x) / zoom;
      const y = v => (bend(pan.y + v * zoom - focus.y, 'y') + focus.y - pan.y) / zoom;
      return warp(x, y);
    }
    return { at, span, floor, weight, flat };
  }

  function warp(x, y) {
    function box(b) {
      const X0 = x(b.x), X1 = x(b.x + b.width), Y0 = y(b.y), Y1 = y(b.y + b.height);
      const s = Math.min(1, (X1 - X0) / b.width, (Y1 - Y0) / b.height);
      return { x: (X0 + X1) / 2, y: (Y0 + Y1) / 2, s, half: { x: b.width / 2, y: b.height / 2 } };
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

  function runs(boxes, units) {
    const byId = new Map(boxes.map(b => [b.id, b])), seen = new Set(), out = [];
    const sameRow = (a, b) => a.y < b.y + b.height && b.y < a.y + a.height;
    for (const ids of units) {
      const members = ids.map(id => byId.get(id)).filter(b => b && !seen.has(b.id));
      members.forEach(b => seen.add(b.id));
      while (members.length) {
        const row = members.filter(b => sameRow(b, members[0])).sort((a, b) => a.x - b.x);
        for (const b of row) members.splice(members.indexOf(b), 1);
        let run = [row[0]];
        for (const b of row.slice(1)) {
          const last = run.at(-1);
          const between = boxes.some(o => !row.includes(o) && sameRow(o, b) &&
            o.x >= last.x + last.width && o.x + o.width <= b.x);
          if (between) { out.push(run); run = [b]; } else run.push(b);
        }
        out.push(run);
      }
    }
    for (const b of boxes) if (!seen.has(b.id)) out.push([b]);
    return out.map(members => {
      const x = Math.min(...members.map(b => b.x)), y = Math.min(...members.map(b => b.y));
      const width = Math.max(...members.map(b => b.x + b.width)) - x;
      const height = Math.max(...members.map(b => b.y + b.height)) - y;
      return { ids: members.map(b => b.id), x, y, width, height };
    });
  }

  function plan(boxes, units = [], segments = []) {
    const groups = runs(boxes, units), slack = 1;
    const unitOf = new Map();
    groups.forEach((g, i) => g.ids.forEach(id => unitOf.set(id, i)));
    const inside = p => groups.findIndex(g =>
      p.x >= g.x - slack && p.x <= g.x + g.width + slack &&
      p.y >= g.y - slack && p.y <= g.y + g.height + slack);
    const pins = { x: [], y: [] };
    for (const s of segments) {
      const a = { x: s.x1, y: s.y1 }, b = { x: s.x2, y: s.y2 };
      const u = [inside(a), inside(b)].find(i => i >= 0);
      if (u === undefined) continue;
      if (Math.abs(a.x - b.x) < .5) {
        pins.x.push({ at: a.x, lo: Math.min(a.y, b.y), hi: Math.max(a.y, b.y), u });
      } else if (Math.abs(a.y - b.y) < .5) {
        pins.y.push({ at: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x), u });
      }
    }
    const pinned = (list, at, along) =>
      list.find(q => Math.abs(q.at - at) < .5 && along >= q.lo - .5 && along <= q.hi + .5)?.u ?? -1;
    const kinds = new Map();
    function kind(p) {
      const key = p.x + ',' + p.y;
      let k = kinds.get(key);
      if (!k) {
        const u = inside(p);
        k = u >= 0 ? { x: u, y: u } : { x: pinned(pins.x, p.x, p.y), y: pinned(pins.y, p.y, p.x) };
        kinds.set(key, k);
      }
      return k;
    }
    function bend(w) {
      const fit = groups.map(g => {
        const X0 = w.x(g.x), X1 = w.x(g.x + g.width), Y0 = w.y(g.y), Y1 = w.y(g.y + g.height);
        const s = Math.min(1, (X1 - X0) / g.width, (Y1 - Y0) / g.height);
        const cx = g.x + g.width / 2, cy = g.y + g.height / 2, X = (X0 + X1) / 2, Y = (Y0 + Y1) / 2;
        return { s, x: v => X + (v - cx) * s, y: v => Y + (v - cy) * s };
      });
      const byId = new Map(boxes.map(b => [b.id, b]));
      function box(id) {
        const b = byId.get(id), f = fit[unitOf.get(id)];
        if (!b || !f) return null;
        return {
          x: f.x(b.x + b.width / 2),
          y: f.y(b.y + b.height / 2),
          s: f.s,
          half: { x: b.width / 2, y: b.height / 2 },
        };
      }
      function point(p) {
        const k = kind(p);
        return {
          x: k.x >= 0 ? fit[k.x].x(p.x) : w.x(p.x),
          y: k.y >= 0 ? fit[k.y].y(p.y) : w.y(p.y),
        };
      }
      function path(points) {
        const out = [];
        points.forEach((p, i) => {
          const q = point(p), prev = points[i - 1], last = out.at(-1);
          if (prev && Math.abs(prev.x - p.x) < .5 && Math.abs(last.x - q.x) > .01) {
            const mid = (last.y + q.y) / 2;
            out.push({ x: last.x, y: mid }, { x: q.x, y: mid });
          } else if (prev && Math.abs(prev.y - p.y) < .5 && Math.abs(last.y - q.y) > .01) {
            const mid = (last.x + q.x) / 2;
            out.push({ x: mid, y: last.y }, { x: mid, y: q.y });
          }
          out.push(q);
        });
        return out;
      }
      return { box, point, path };
    }
    return { groups, bend };
  }

  return { create, warp, flat: flatWarp, anchor, sideOf, plan };
}());
if (typeof self !== 'undefined') {
  self.lente = lente;
  self.zanni = self.zanni || {};
  self.zanni.lente = lente;
}
if (typeof module === 'object' && module.exports) module.exports = lente;
