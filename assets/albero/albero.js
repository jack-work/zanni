var albero = (function () {
  'use strict';

  const lente = typeof require === 'function'
    ? require('./lente.js')
    : (typeof self !== 'undefined' ? (self.lente || (self.zanni && self.zanni.lente)) : null);

  function mount(doc, options = {}) {
    const win = doc.defaultView, ns = 'http://www.w3.org/2000/svg';
    const ready = options.ready || (() => true),
      sheetHeight = options.sheet || (() => graph.height);
    const minFit = options.minFit ?? .55, wholeFit = options.wholeFit ?? minFit;
    let floor = minFit, whole = false;
    const lens = options.lens || null;
    const filling = options.fillWhen ? win.matchMedia(options.fillWhen) : null;
    const fill = () => !!(options.fill || lens) && (!filling || filling.matches);
    const readable = options.readable || 0;
    let graph = null, zoom = 1, pan = { x: 0, y: 0 }, held = false, frame = 0, restoring = false;
    let lifted = null, glide = 0, bentBoxes = new Map();
    const listeners = [];
    const still = win.matchMedia('(prefers-reduced-motion: reduce)');
    function el(tag, text, cls) {
      const n = doc.createElement(tag);
      if (text !== undefined) n.textContent = text;
      if (cls) n.className = cls;
      return n;
    }
    function svg(tag, attrs) {
      const n = doc.createElementNS(ns, tag);
      for (const [key, value] of Object.entries(attrs)) n.setAttribute(key, value);
      return n;
    }
    function listen(target, name, fn, opts) {
      target.addEventListener(name, fn, opts);
      listeners.push(() => target.removeEventListener(name, fn, opts));
    }
    function button(text, action, cls = 'z2-btn', tipText) {
      const n = el('button', text, cls);
      n.type = 'button';
      n.addEventListener('click', action);
      if (tipText) n.setAttribute('data-tip-text', tipText);
      return n;
    }
    function tipped(n, title, text) {
      if (!text) return n;
      n.setAttribute('data-tip-title', title);
      n.setAttribute('data-tip-text', text);
      return n;
    }
    function place(n, box) {
      Object.assign(n.style, {
        left: box.x + 'px',
        top: box.y + 'px',
        width: box.width + 'px',
        height: box.height + 'px',
      });
      return n;
    }
    function move(n, frames, delay = 0) {
      if (still.matches || typeof n.animate !== 'function') return;
      n.animate(frames, {
        duration: 190,
        delay,
        easing: 'cubic-bezier(.2,.7,.2,1)',
        fill: 'backwards',
      });
    }

    const zoomLabel = el('output', '100%', 'ordine-zoom');
    const less = button('−', () => zoomAt(zoom / 1.15), 'z2-btn ordine-step', 'Zoom out.'),
      more = button('+', () => zoomAt(zoom * 1.15), 'z2-btn ordine-step', 'Zoom in.');
    less.setAttribute('aria-label', 'Zoom out');
    more.setAttribute('aria-label', 'Zoom in');
    const controls = [
      less,
      zoomLabel,
      more,
      button(
        'Fit',
        () => {
          settle();
          held = false;
          floor = options.whole ? minFit : wholeFit;
          whole = !options.whole;
          fit();
        },
        'z2-btn',
        options.fitTip || 'Fit the chart to the panel.',
      ),
    ];
    if (options.whole) {
      controls.push(button(
        options.whole,
        () => {
          settle();
          held = false;
          floor = wholeFit;
          whole = true;
          fit();
        },
        'z2-btn ordine-whole',
        options.wholeTip || 'Zoom out to show every card.',
      ));
    }

    const viewport = el('div', undefined, 'ordine-viewport'),
      scene = el('div', undefined, 'ordine-scene');
    viewport.tabIndex = 0;
    viewport.setAttribute(
      'aria-label',
      options.label || 'Map. Drag to pan. Use the buttons or pinch to zoom.',
    );
    const groups = el('div'),
      lines = svg('svg', { class: 'ordine-lines', 'aria-hidden': 'true' }),
      cards = el('div');
    scene.append(groups, lines, cards);
    viewport.append(scene);
    function marked() {
      const on = fill();
      viewport.classList.toggle('ordine-fill', on);
      return on;
    }
    marked();

    function room() {
      const inset = options.inset?.() || {}, h = viewport.clientHeight;
      const top = Math.max(0, Math.min(h - 1, inset.top || 0));
      const bottom = Math.max(0, Math.min(h - 1 - top, inset.bottom || 0));
      return {
        x: 0,
        y: top,
        w: Math.max(1, viewport.clientWidth),
        h: Math.max(1, h - top - bottom),
      };
    }
    function focus() {
      if (lifted) return lifted.at;
      const r = room();
      return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    }
    const lensOn = () => !!lens && fill() && !still.matches;
    function filled(p) {
      const f = focus();
      return {
        x: Math.min(f.x, Math.max(f.x - graph.width * zoom, p.x)),
        y: Math.min(f.y, Math.max(f.y - graph.height * zoom, p.y)),
      };
    }
    function cutsAt(p, axis) {
      const r = room(), lo = axis === 'x' ? r.x : r.y, hi = lo + (axis === 'x' ? r.w : r.h);
      const view = {
        zoom, pan: p, focus: focus(), width: viewport.clientWidth, height: viewport.clientHeight,
      };
      const w = bentBy(lensOn() ? lens.at(view) : lente.flat);
      const anchor = options.anchor?.();
      let cuts = 0;
      for (const b of graph.nodes) {
        const c = w.box(b.id), mid = p[axis] + c[axis] * zoom, half = c.half[axis] * c.s * zoom;
        const a = mid - half, z = mid + half, out = a < lo - .5 || z > hi + .5;
        if (out && b.id === anchor) return graph.nodes.length + 1;
        if (z > 0 && a < hi && out) cuts++;
      }
      return cuts;
    }
    function uncut(axis) {
      const span = (axis === 'x' ? room().w : room().h) / 2, coarse = 4;
      let best = { p: pan, cuts: cutsAt(pan, axis), d: 0 };
      const at = (d) => {
        const p = filled({ ...pan, [axis]: pan[axis] + d });
        const cuts = cutsAt(p, axis);
        if (cuts < best.cuts || (cuts === best.cuts && Math.abs(d) < Math.abs(best.d))) {
          best = { p, cuts, d };
        }
      };
      for (let d = coarse; d <= span && best.cuts; d += coarse) {
        at(d);
        at(-d);
      }
      const near = best.d;
      for (let d = near - coarse + 1; d < near + coarse && best.cuts; d++) if (d) at(d);
      pan = best.p;
      return best.cuts;
    }
    function boundPan() {
      if (!graph || !viewport.clientWidth) return;
      if (fill()) {
        pan = filled(pan);
        return;
      }
      const w = graph.width * zoom,
        h = graph.height * zoom,
        vw = viewport.clientWidth,
        vh = viewport.clientHeight || h;
      const keepX = Math.min(64, w), keepY = Math.min(64, h);
      pan = {
        x: Math.min(vw - keepX, Math.max(keepX - w, pan.x)),
        y: Math.min(vh - keepY, Math.max(keepY - h, pan.y)),
      };
    }
    function applyCamera() {
      boundPan();
      scene.style.setProperty('--ordine-zoom', String(zoom));
      scene.style.transform = `translate(${pan.x}px,${pan.y}px) scale(${zoom})`;
      zoomLabel.textContent = Math.round(zoom * 100) + '%';
      scheduleBend();
      options.onCamera?.({ held });
    }
    let bendFrame = 0, bentFlat = true, planned = null;
    const shapes = new WeakMap();
    function bentBy(w) {
      planned ??= lente.plan(graph.nodes, graph.units || [], graph.segments || []);
      return (lifted?.plan ?? planned).bend(w);
    }
    function scheduleBend() {
      if (!lens || bendFrame) return;
      bendFrame = win.requestAnimationFrame(() => { bendFrame = 0; bend(); });
    }
    function shapeOf(n) {
      let shape = shapes.get(n);
      if (shape) return shape;
      const d = n.getAttribute('d') || '',
        move = /^translate\(([-\d.e]+),([-\d.e]+)\)(.*)$/.exec(n.getAttribute('transform') || '');
      if (n.tagName === 'circle') {
        shape = {
          kind: 'dot',
          points: [{ x: +n.getAttribute('cx'), y: +n.getAttribute('cy') }],
        };
      } else if (move) {
        shape = { kind: 'tip', rest: move[3], points: [{ x: +move[1], y: +move[2] }] };
      } else if (/^(\s*[ML]\s*[-\d.e]+[ ,][-\d.e]+)+\s*$/.test(d)) {
        shape = {
          kind: 'path',
          points: [...d.matchAll(/[ML]\s*([-\d.e]+)[ ,]([-\d.e]+)/g)].map((m) => ({
            x: +m[1],
            y: +m[2],
          })),
        };
      } else shape = { kind: 'other', points: [] };
      shapes.set(n, shape);
      return shape;
    }
    function bend() {
      if (!graph) return;
      const on = lensOn();
      if (!on && bentFlat) return;
      const view = {
        zoom,
        pan,
        focus: focus(),
        width: viewport.clientWidth,
        height: viewport.clientHeight,
        weight: lifted ? 1 : undefined,
        keep: keepOf(),
      };
      const raw = on ? lens.at(view) : lente.flat, w = bentBy(raw), warped = new Map();
      for (const b of graph.nodes) warped.set(b.id, w.box(b.id));
      bentBoxes = warped;
      for (const n of cards.children) {
        const b = graph.nodes.find((box) => box.id === (n.dataset.role || n.dataset.item)),
          c = b && warped.get(b.id);
        if (!c) continue;
        n.style.transformOrigin = 'center';
        n.style.transform = on
          ? `translate(${c.x - b.x - b.width / 2}px,${c.y - b.y - b.height / 2}px) scale(${c.s})`
          : '';
      }
      const regions = [...groups.children], marks = graph.groups || [];
      [...marks, ...(graph.labels || [])].forEach((g, i) => {
        const n = regions[i];
        if (!n) return;
        n.style.transformOrigin = '0 0';
        if (!on) {
          n.style.transform = '';
          return;
        }
        const dx = raw.x(g.x) - g.x, dy = raw.y(g.y) - g.y;
        const sx = (raw.x(g.x + g.width) - raw.x(g.x)) / g.width;
        const sy = (raw.y(g.y + g.height) - raw.y(g.y)) / g.height;
        const scale = i < marks.length
          ? `${sx},${sy}`
          : raw.box({ x: g.x, y: g.y, width: 160, height: 24 }).s;
        n.style.transform = `translate(${dx}px,${dy}px) scale(${scale})`;
      });
      for (const n of lines.children) {
        const shape = shapeOf(n);
        const pts = shape.kind === 'path' ? w.path(shape.points) : shape.points.map(w.point);
        if (shape.kind === 'dot') {
          n.setAttribute('cx', pts[0].x);
          n.setAttribute('cy', pts[0].y);
        } else if (shape.kind === 'tip') {
          n.setAttribute('transform', `translate(${pts[0].x},${pts[0].y})${shape.rest}`);
        } else if (shape.kind === 'path') n.setAttribute('d', polyline(pts));
      }
      bentFlat = !on;
    }
    function fitFill() {
      const r = room(), pad = 12, size = Math.min(viewport.clientWidth, viewport.clientHeight);
      const half = { x: r.w / 2 - pad, y: r.h / 2 - pad };
      const centre = { x: graph.width / 2, y: graph.height / 2 };
      const middle =
        lensOn() && graph.nodes.length
          ? graph.nodes
              .map((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }))
              .reduce((a, b) =>
                Math.hypot(a.x - centre.x, a.y - centre.y) <=
                Math.hypot(b.x - centre.x, b.y - centre.y)
                  ? a
                  : b,
              )
          : centre;
      const fitsOn = (axis, z) => {
        const at = middle[axis], extent = axis === 'x' ? graph.width : graph.height;
        const a = Math.max(at, extent - at) * z;
        return (lensOn() ? lens.span(a, size, axis, z) : a) <= half[axis];
      };
      const fits = z => fitsOn('x', z) && fitsOn('y', z);
      const search = (lo, hi, ok) => {
        if (ok(hi)) return hi;
        if (!ok(lo)) return lo;
        for (let i = 0; i < 24; i++) {
          const mid = (lo + hi) / 2;
          if (ok(mid)) lo = mid;
          else hi = mid;
        }
        return lo;
      };
      if (!held) {
        const plain = Math.max(
          floor,
          Math.min(1, (2 * half.x) / graph.width, (2 * half.y) / graph.height),
        );
        if (lensOn()) {
          const tune = z => {
            const least = whole ? .05 : Math.min(1, readable / z);
            for (const axis of ['x', 'y']) {
              lens.floor[axis] = search(Math.max(0.05, least), Math.max(0.6, least), (m) => {
                lens.floor[axis] = m;
                return fitsOn(axis, z);
              });
            }
            return fits(z);
          };
          zoom = plain;
          if (!tune(zoom)) {
            const lowest = whole || !readable ? wholeFit : Math.min(zoom, readable);
            const smaller = search(lowest, zoom, tune);
            if (tune(smaller) || whole || !readable) zoom = smaller;
            else tune(zoom);
          }
        } else {
          zoom = search(Math.min(wholeFit, plain), 1, fits);
          if (!whole && readable) zoom = Math.max(zoom, Math.min(1, readable));
        }
        const aim = () => {
          const head =
            !fitsOn('x', zoom) &&
            options.anchor &&
            graph.nodes.find((b) => b.id === options.anchor());
          pan = {
            x: r.x + r.w / 2 - (head ? head.x + head.width / 2 : middle.x) * zoom,
            y: fitsOn('y', zoom) ? r.y + r.h / 2 - middle.y * zoom : r.y + pad
          };
        };
        aim();
        if (typeof options.uncut === 'function' ? options.uncut() : options.uncut) {
          const settle = () => {
            pan = filled(pan);
            uncut('x');
            uncut('y');
            return uncut('x') + cutsAt(pan, 'y');
          };
          const start = zoom;
          const first = settle();
          let best = { zoom, pan, cuts: first };
          for (let k = 1; best.cuts && k <= 10 && start * (1 - k / 100) >= readable; k++) {
            zoom = start * (1 - k / 100);
            aim();
            const cuts = settle();
            if (cuts < best.cuts) best = { zoom, pan, cuts };
          }
          zoom = best.zoom;
          pan = best.pan;
        }
      }
      applyCamera();
    }
    function fit() {
      if (!graph || !ready() || !viewport.clientWidth) return;
      if (marked()) {
        if (viewport.style.height) viewport.style.height = '';
        return fitFill();
      }
      const room = Math.max(560, Math.min(920, win.innerHeight - 250));
      if (!held) {
        zoom = Math.max(
          floor,
          Math.min(1, (viewport.clientWidth - 32) / graph.width, (room - 76) / sheetHeight()),
        );
      }
      const tall = Math.max(room, Math.ceil(graph.height * zoom) + 76) + 'px';
      if (viewport.style.height !== tall) viewport.style.height = tall;
      const spare = viewport.clientWidth - graph.width * zoom, open = (graph.groups || [])[0];
      if (!held) {
        pan = { x: spare < 0 && open ? 8 - open.x * zoom : spare / 2, y: 16 };
        reveal(doc.activeElement);
      }
      applyCamera();
    }
    function reveal(target) {
      const node =
        target && cards.contains(target) && target.matches(':focus-visible')
          ? target.closest('.ordine-node')
          : null;
      const id = node && (node.dataset.role || node.dataset.item);
      const box = id && graph ? graph.nodes.find(b => b.id === id) : null;
      if (!box) return false;
      if (lensOn()) return centre(box);
      const margin = 8, vw = viewport.clientWidth, vh = viewport.clientHeight;
      const shift = (lo, size, room) =>
        lo < margin || size > room - margin * 2
          ? margin - lo
          : lo + size > room - margin
            ? room - margin - lo - size
            : 0;
      const dx = shift(pan.x - viewport.scrollLeft + box.x * zoom, box.width * zoom, vw),
        dy = shift(pan.y - viewport.scrollTop + box.y * zoom, box.height * zoom, vh);
      if (!dx && !dy) return false;
      pan = { x: pan.x + dx, y: pan.y + dy };
      return true;
    }
    function centre(box) {
      const f = focus(),
        x = f.x - (box.x + box.width / 2) * zoom,
        y = f.y - (box.y + box.height / 2) * zoom;
      if (Math.abs(x - pan.x) < .5 && Math.abs(y - pan.y) < .5) return false;
      held = true;
      pan = { x, y };
      return true;
    }
    function scheduleFit() {
      if (frame) win.cancelAnimationFrame(frame);
      frame = win.requestAnimationFrame(() => { frame = 0; fit(); });
    }
    function settle() {
      if (glide) win.cancelAnimationFrame(glide);
      glide = 0;
      if (!lifted) return;
      Object.assign(lens.floor, lifted.floor);
      lifted = null;
      viewport.dataset.magnified = '';
    }
    function keepOf() {
      if (!lifted) return undefined;
      const f = focus(), b = lifted.block, t = lifted.t;
      const base = lens.flat * Math.min(viewport.clientWidth, viewport.clientHeight);
      const side = (lo, hi, axis) => [
        base + (Math.max(0, f[axis] - (pan[axis] + lo * zoom)) - base) * t,
        base + (Math.max(0, pan[axis] + hi * zoom - f[axis]) - base) * t,
      ];
      return { x: side(b.x, b.x + b.width, 'x'), y: side(b.y, b.y + b.height, 'y') };
    }
    function travel(to, done) {
      if (glide) win.cancelAnimationFrame(glide);
      const from = { zoom, pan, at: focus(), floor: { ...lens.floor }, t: lifted.t };
      const mix = (a, b, t) => a + (b - a) * t;
      const step = t => {
        zoom = mix(from.zoom, to.zoom, t);
        pan = { x: mix(from.pan.x, to.pan.x, t), y: mix(from.pan.y, to.pan.y, t) };
        lifted.at = { x: mix(from.at.x, to.at.x, t), y: mix(from.at.y, to.at.y, t) };
        lifted.t = mix(from.t, to.t, t);
        lens.floor.x = mix(from.floor.x, to.floor.x, t);
        lens.floor.y = mix(from.floor.y, to.floor.y, t);
        applyCamera();
      };
      if (still.matches) {
        step(1);
        done?.();
        return;
      }
      const start = win.performance.now(), length = 260;
      const tick = now => {
        const t = Math.min(1, (now - start) / length);
        step(1 - Math.pow(1 - t, 3));
        glide = t < 1 ? win.requestAnimationFrame(tick) : 0;
        if (t >= 1) done?.();
      };
      glide = win.requestAnimationFrame(tick);
    }
    function nearest(at) {
      let best = null, gap = Infinity;
      for (const b of graph.nodes) {
        const half = { x: b.width / 2, y: b.height / 2 };
        const c = bentBoxes.get(b.id) ?? { x: b.x + half.x, y: b.y + half.y, s: 1, half };
        const x = pan.x + c.x * zoom, y = pan.y + c.y * zoom;
        const dx = Math.max(0, Math.abs(at.x - x) - c.half.x * c.s * zoom);
        const dy = Math.max(0, Math.abs(at.y - y) - c.half.y * c.s * zoom);
        if (Math.hypot(dx, dy) < gap) { gap = Math.hypot(dx, dy); best = b; }
      }
      return best;
    }
    function magnify(at) {
      if (!lens || !graph) return;
      if (lifted) {
        const was = lifted.held;
        travel({ ...lifted.back, floor: lifted.floor, t: 0 }, () => {
          settle();
          held = was;
        });
        return;
      }
      const card = nearest(at);
      if (!card) return;
      const family = familyOf(card.id), ids = new Set(family.ids);
      const members = graph.nodes.filter(b => ids.has(b.id));
      const heads = graph.nodes.filter(b => family.heads.includes(b.id));
      const hx = Math.min(...heads.map(b => b.x)), hy = Math.min(...heads.map(b => b.y));
      const near = {
        x: (hx + Math.max(...heads.map(b => b.x + b.width))) / 2,
        y: (hy + Math.max(...heads.map(b => b.y + b.height))) / 2,
      };
      const x0 = Math.min(...members.map(b => b.x)), y0 = Math.min(...members.map(b => b.y));
      const block = {
        x: x0,
        y: y0,
        width: Math.max(...members.map(b => b.x + b.width)) - x0,
        height: Math.max(...members.map(b => b.y + b.height)) - y0,
      };
      const r = room(), share = options.magnifyShare ?? .8;
      const fits = Math.min((r.w * share) / block.width, (r.h * share) / block.height);
      const z = Math.max(Math.min(options.magnifyZoom ?? 1, zoom * options.magnify, fits), zoom);
      const strong = Math.min(lens.floor.x, lens.floor.y, options.magnifyFloor ?? .2);
      const middle = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
      const back = { zoom, pan, at: focus() };
      const units = [
        ...(graph.units || []).map(u => u.filter(id => !ids.has(id))),
        [...ids],
      ];
      lifted = {
        at: back.at, floor: { ...lens.floor }, back, block, held, t: 0,
        plan: lente.plan(graph.nodes, units, graph.segments || []),
      };
      viewport.dataset.magnified = 'true';
      held = true;
      travel({
        zoom: z,
        pan: {
          x: settleOn(block.x, block.width, near.x, r.x, r.w, z),
          y: settleOn(block.y, block.height, near.y, r.y, r.h, z),
        },
        at: middle,
        floor: { x: strong, y: strong },
        t: 1,
      });
    }
    function settleOn(lo, size, near, start, length, z) {
      const middle = start + length / 2;
      if (size * z <= length) return middle - (lo + size / 2) * z;
      const p = middle - near * z;
      return Math.min(start - lo * z, Math.max(start + length - (lo + size) * z, p));
    }
    function familyOf(id) {
      const hubs = graph.hubs || [];
      const own = hubs.filter(h => h.sources.includes(id) && h.targets.length);
      const of = own.length ? own : hubs.filter(h => h.targets.includes(id));
      const heads = [...new Set(of.flatMap(h => h.sources))];
      const ids = [...heads, ...of.flatMap(h => h.targets)];
      return ids.length ? { ids, heads } : { ids: [id], heads: [id] };
    }
    function zoomAt(value, x = viewport.clientWidth / 2, y = viewport.clientHeight / 2) {
      const old = zoom;
      held = true;
      zoom = Math.max(Math.min(.2, wholeFit), Math.min(2, value));
      pan = { x: x - (x - pan.x) * zoom / old, y: y - (y - pan.y) * zoom / old };
      applyCamera();
    }
    function polyline(points) {
      return points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ');
    }
    function tip(points, cls) {
      const a = points.at(-2),
        b = points.at(-1),
        angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      return svg('path', {
        d: 'M-8,-4L-1,0L-8,4Z',
        class: cls + ' ordine-tip',
        transform: `translate(${b.x},${b.y}) rotate(${angle})`,
      });
    }
    function strokes(segments, cls) {
      for (const s of segments) {
        lines.append(svg('path', { d: `M${s.x1},${s.y1}L${s.x2},${s.y2}`, class: cls }));
      }
    }
    function drawLines(selected, merge, extra) {
      if (!graph) return;
      lines.replaceChildren();
      strokes(graph.segments, 'ordine-command');
      for (const p of graph.junctions) {
        lines.append(svg('circle', { cx: p.x, cy: p.y, r: 2.4, class: 'ordine-junction' }));
      }
      for (const e of graph.edges) lines.append(tip(e.points, 'ordine-command'));
      if (!selected) return;
      const touches = (e) =>
        e.from === selected || e.to === selected || (e.via || e.sources || []).includes(selected);
      const active = graph.edges.filter(touches);
      strokes(merge([...active, ...(graph.joins || []).filter(touches)]), 'ordine-active');
      for (const e of active) lines.append(tip(e.points, 'ordine-active'));
      if (extra) extra({ lines, svg, tip, polyline });
    }
    function card(spec, box) {
      const n = place(el('article', undefined, 'ordine-node ordine-' + box.kind), box);
      n.dataset.role = spec.id;
      n.classList.toggle('ordine-open', !!spec.open);
      n.classList.toggle('ordine-picked', !!spec.picked);
      n.classList.toggle('ordine-match', !!spec.match);
      n.classList.toggle('ordine-quiet', !!spec.quiet);
      const pick = button(undefined, spec.onPick, 'ordine-pick');
      pick.setAttribute('aria-pressed', String(!!spec.picked));
      const rank = el('span', undefined, 'ordine-rank');
      if (spec.mark) rank.append(el('i', undefined, 'ordine-dot ordine-' + spec.mark));
      rank.append(el('span', spec.line));
      if (spec.flag) {
        rank.append(el('span', spec.flag.text, 'ordine-drift ordine-drift-' + spec.flag.tone));
      } else if (spec.state) rank.append(el('span', spec.state, 'ordine-state'));
      pick.append(el('strong', spec.title, 'ordine-name'), rank);
      if (spec.summary) pick.append(el('span', spec.summary, 'ordine-summary'));
      tipped(pick, spec.title, spec.tip);
      n.append(pick);
      if (spec.footer) {
        const f = spec.footer, fold = button(undefined, f.onToggle, 'ordine-fold', f.tip);
        fold.setAttribute('aria-expanded', String(!!f.expanded));
        fold.setAttribute('aria-label', f.label);
        fold.append(el('span', undefined, 'z2-caret'), el('span', f.text));
        n.append(fold);
      }
      return n;
    }
    function drawCards(before, draw) {
      const focus =
        doc.activeElement && cards.contains(doc.activeElement) ? doc.activeElement : null;
      const focusId = focus
          ? (focus.closest('[data-role]') || focus).dataset.role || focus.dataset.item
          : null,
        focusFold = !!(focus && focus.classList.contains('ordine-fold'));
      cards.replaceChildren();
      groups.replaceChildren();
      for (const group of graph.groups || []) {
        const n = place(el('div', undefined, 'ordine-group'), group);
        if (draw.group) draw.group(group, n);
        groups.append(n);
        if (before) move(n, [{ opacity: 0 }, { opacity: 1 }], 60);
      }
      for (const label of graph.labels || []) {
        const n = el('span', label.text, 'ordine-label');
        Object.assign(n.style, { left: label.x + 'px', top: label.y + 'px' });
        groups.append(n);
        if (before) move(n, [{ opacity: 0 }, { opacity: 1 }], 90);
      }
      let fresh = 0;
      for (const box of graph.nodes) {
        const n = draw.node(box);
        cards.append(n);
        if (!before) continue;
        const was = before.get(box.id);
        if (was && (was.x !== box.x || was.y !== box.y)) {
          move(n, [
            { transform: `translate(${was.x - box.x}px,${was.y - box.y}px)` },
            { transform: 'none' },
          ]);
        } else if (!was) {
          move(
            n,
            [
              { opacity: 0, transform: 'translateY(-8px)' },
              { opacity: 1, transform: 'none' },
            ],
            60 + Math.min(fresh++, 10) * 16,
          );
        }
      }
      if (before) move(lines, [{ opacity: 0 }, { opacity: 1 }], 110);
      if (focusId) {
        const again = [...cards.querySelectorAll('[data-role],[data-item]')].find(
          (n) => (n.dataset.role || n.dataset.item) === focusId,
        );
        const target =
          again &&
          (again.dataset.item
            ? again
            : again.querySelector(focusFold ? '.ordine-fold' : '.ordine-pick') ||
              again.querySelector('.ordine-pick'));
        if (target) {
          restoring = true;
          try {
            target.focus({ preventScroll: true });
          } finally {
            restoring = false;
          }
        }
      }
    }
    function show(next) {
      graph = next;
      planned = null;
      scene.style.width = graph.width + 'px'; scene.style.height = graph.height + 'px';
      lines.setAttribute('width', graph.width);
      lines.setAttribute('height', graph.height);
      lines.setAttribute('viewBox', `0 0 ${graph.width} ${graph.height}`);
    }
    function clear() {
      graph = null;
      cards.replaceChildren(); lines.replaceChildren(); groups.replaceChildren();
    }

    const pointers = new Map();
    let drag = null, pinch = null, draggedAt = 0;
    const tapSlop = 12;
    listen(viewport, 'pointerdown', e => {
      const onNode = !!e.target.closest('.ordine-node');
      if ((onNode && !fill()) || (e.pointerType === 'mouse' && e.button !== 0)) return;
      draggedAt = 0;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!onNode) viewport.setPointerCapture(e.pointerId);
      if (pointers.size === 1) {
        drag = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, onNode, moved: false };
      }
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom };
        drag = null;
      }
    });
    listen(viewport, 'pointermove', e => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2 && pinch?.distance) {
        const [a, b] = [...pointers.values()], r = viewport.getBoundingClientRect();
        zoomAt(
          (pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.distance,
          (a.x + b.x) / 2 - r.left,
          (a.y + b.y) / 2 - r.top,
        );
      } else if (drag && (travelled(e) || (held && !drag.onNode) || drag.moved)) {
        if (drag.onNode && !drag.moved) viewport.setPointerCapture(e.pointerId);
        drag.moved = true;
        held = true;
        pan = { x: drag.px + e.clientX - drag.x, y: drag.py + e.clientY - drag.y };
        applyCamera();
      }
    });
    function travelled(e) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      return drag.onNode ? Math.hypot(dx, dy) > tapSlop : Math.abs(dx) + Math.abs(dy) > 3;
    }
    function endPointer(e) { pointers.delete(e.pointerId); drag = null; pinch = null; }
    listen(viewport, 'pointerup', e => {
      const far = drag && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 3;
      if (drag?.moved && (drag.onNode || far)) draggedAt = e.timeStamp;
      endPointer(e);
    });
    if (options.magnify) {
      listen(viewport, 'click', e => {
        if (e.defaultPrevented || e.detail === 0 || e.target.closest('.ordine-node')) return;
        const r = viewport.getBoundingClientRect();
        magnify({ x: e.clientX - r.left, y: e.clientY - r.top });
      });
      listen(win, 'keydown', e => {
        if (e.key !== 'Escape' || !lifted || e.defaultPrevented) return;
        e.preventDefault();
        magnify();
      });
    }
    listen(viewport, 'click', e => {
      const fromDrag = draggedAt && e.detail > 0 && e.timeStamp - draggedAt < 500;
      draggedAt = 0;
      if (!fromDrag) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    listen(viewport, 'pointercancel', endPointer);
    listen(viewport, 'lostpointercapture', e => { if (e.target === viewport) endPointer(e); });
    listen(viewport, 'scroll', () => {
      if (!viewport.scrollLeft && !viewport.scrollTop) return;
      pan = { x: pan.x - viewport.scrollLeft, y: pan.y - viewport.scrollTop };
      if (drag) {
        drag = { ...drag, px: drag.px - viewport.scrollLeft, py: drag.py - viewport.scrollTop };
      }
      viewport.scrollLeft = 0;
      viewport.scrollTop = 0;
      applyCamera();
    });
    listen(viewport, 'focusin', e => {
      if (restoring || !reveal(e.target)) return;
      applyCamera();
    });
    listen(viewport, 'wheel', e => {
      if (!e.ctrlKey && fill()) {
        e.preventDefault();
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX,
          dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
        held = true;
        pan = { x: pan.x - dx, y: pan.y - dy };
        applyCamera();
        return;
      }
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = viewport.getBoundingClientRect();
      zoomAt(zoom * Math.exp(-e.deltaY * .004), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    if (lens) listen(still, 'change', () => { held = false; fit(); bend(); });
    if (filling) listen(filling, 'change', () => {
      marked();
      held = false;
      whole = false;
      floor = minFit;
      fit();
      bend();
    });
    let seen = null;
    function resized() {
      const size = { width: viewport.clientWidth, height: viewport.clientHeight };
      const change = { kind: 'resize', from: seen, to: size, fill: fill() };
      seen = size;
      if (reframe(change) === 'keep') return applyCamera();
      if (fill() && change.from) held = false;
      scheduleFit();
    }
    const observer = new win.ResizeObserver(resized);
    observer.observe(viewport);
    listen(win, 'resize', resized);

    return {
      viewport, scene, cards, lines, controls,
      el, svg, button, tipped, place, listen,
      card, show, clear, fit, scheduleFit, bend,
      centreOn(id) {
        const box = graph && graph.nodes.find(b => b.id === id);
        if (!box || !viewport.clientWidth) return;
        settle();
        centre(box);
        applyCamera();
        bend();
      },
      drawCards: (before, draw) => drawCards(before, draw),
      drawLines,
      graph: () => graph,
      detach() {
        observer.disconnect();
        if (frame) win.cancelAnimationFrame(frame);
        if (bendFrame) win.cancelAnimationFrame(bendFrame);
        if (glide) win.cancelAnimationFrame(glide);
        listeners.forEach(remove => remove());
      }
    };
  }

  function reframe(change) {
    if (change.kind === 'pick') return 'keep';
    if (change.kind !== 'resize' || !change.from) return 'fit';
    const { from, to } = change;
    const bar = to.width === from.width && Math.abs(to.height - from.height) < 120;
    return change.fill && bar ? 'keep' : 'fit';
  }

  return { mount, reframe };
}());
if (typeof self !== 'undefined') {
  self.albero = albero;
  self.zanni = self.zanni || {};
  self.zanni.albero = albero;
}
if (typeof module === 'object' && module.exports) module.exports = albero;
