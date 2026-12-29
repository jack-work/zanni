(() => {
  const own = Element.prototype.setPointerCapture; Element.prototype.setPointerCapture = function (id) { try { own.call(this, id); } catch {} };
  const P = (window.probe = { frames: [], known: () => rest.size, writes: 0, on: false, worst: [], names: new Map() });
  let svg, records = [], lastSig = "", lastIds = new Set(), rest = new Map(), frame = 0;
  const seen = new MutationObserver((r) => records.push(...r));
  const parsed = new Map();
  const ends = (d) => { let e = parsed.get(d); if (!e) { e = d.split("M").filter(Boolean).map((s) => { const all = s.match(/-?[\d.]+/g).map(Number); return [all.at(-2), all.at(-1)]; }); parsed.set(d, e); if (parsed.size > 400) parsed.delete(parsed.keys().next().value); } return e; };
  const faded = (e) => { let o = 1; for (let n = e; n && n !== document; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return o; };
  const sample = () => {
    const now = document.querySelector(".ordine-lines");
    if (!now) return;
    if (now !== svg) { svg = now; seen.disconnect(); seen.observe(svg, { childList: true, subtree: true, attributes: true, characterData: true }); }
    records.push(...seen.takeRecords());
    const made = records.length; records = [];
    const paths = [...svg.querySelectorAll("path, circle")];
    const sig = paths.map((p) => p.getAttribute("class") + (p.getAttribute("d") ?? p.getAttribute("cx") + p.getAttribute("cy")) + (p.parentElement === svg ? "" : p.parentElement.getAttribute("transform"))).join("|") + svg.getAttribute("viewBox");
    const box = svg.getBoundingClientRect(), zoom = box.width / Number(svg.getAttribute("width") || 1) || 1;
    const all = [];
    for (const p of paths) {
      if (!p.matches(".ordine-command, .ordine-active") || p.matches(".ordine-tip, .ordine-junction")) continue;
      const by = p.parentElement === svg ? [0, 0] : (p.parentElement.getAttribute("transform")?.match(/-?[\d.]+/g) ?? [0, 0]).map(Number);
      for (const [x, y] of ends(p.getAttribute("d") ?? "")) all.push([x + by[0], y + by[1]]);
    }
    const view = document.querySelector(".ordine-viewport").getBoundingClientRect(), off = [], empty = [], ids = new Set(); let shown = 0, blank = 0, asleep = 0, cut = 0; const boxes = [];
    const every = [...document.querySelectorAll(".zr-tp-sheet article")];
    const head = every.reduce((a, c) => (!a || c.getBoundingClientRect().top < a.getBoundingClientRect().top ? c : a), undefined);
    for (const c of every) {
      ids.add(c.dataset.role);
      const r = c.getBoundingClientRect(), awake = c.firstElementChild.checkVisibility({ contentVisibilityAuto: true });
      if (!awake) asleep++;
      const x = (r.left - box.left) / zoom, y = (r.top - box.top) / zoom, w = r.width / zoom, h = r.height / zoom;
      if (P.learn && !rest.has(c.dataset.role)) {
        const near = all.map(([a, b]) => [a - x, (b - y) / h]).filter(([a, b]) => (a <= 1 && a > -14 && Math.abs(b - 0.5) < 0.02) || (Math.abs(b) < 0.25 && b <= 0.02 && Math.abs(a - w / 2) < 1.5));
        if (near.length) rest.set(c.dataset.role, near[0]);
      }
      if (r.right < view.left || r.left > view.right || r.bottom < view.top || r.top > view.bottom) continue;
      shown++;
      boxes.push([c.dataset.role, r.left, r.top, r.width, zoom, Number(getComputedStyle(c).opacity) > 0.95 && !c.matches(".zr-tp-lifted"), r.height]);
      if (!awake) { blank++; cut = Math.max(cut, Math.round(Math.min(r.bottom, view.bottom) - Math.max(r.top, view.top))); }
      const usual = rest.get(c.dataset.role);
      if (usual !== undefined && c !== head) {
        let least = Infinity;
        for (const [a, b] of all) least = Math.min(least, Math.hypot(a - x - usual[0], b - y - usual[1] * h));
        if (least > 2) off.push([c.dataset.role, Math.round(Math.min(least, 9999))]);
      }
      if (Number(getComputedStyle(c).opacity) < 0.99) empty.push(c.dataset.role);
    }
    const f = { n: frame, t: performance.timeOrigin + performance.now(), records: made, same: made > 0 && sig === lastSig, changed: sig !== lastSig, dim: Math.round(faded(svg) * 100) / 100, off: off.length, far: off.reduce((m, [, d]) => Math.max(m, Math.abs(d)), 0), faded: empty.length, blank, asleep, cut, lifted: document.querySelectorAll(".zr-tp-lifted").length, shown, cardsSame: ids.size === lastIds.size && [...ids].every((i) => lastIds.has(i)), phase: P.phase ?? "" };
    lastSig = sig; lastIds = ids;
    const clear = boxes.filter((a) => !boxes.some((b) => b !== a && Math.abs(a[1] - b[1]) < a[3] && b[2] + b[6] > a[2] && b[2] < a[2] + 36 * zoom));
    if (P.on) P.frames.push({ ...f, cards: clear, top: view.top, foot: view.bottom, covers: [...document.querySelectorAll(".com-found, .zr-stage-pane")].map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }) });
  };
  const port = new MessageChannel(); port.port1.onmessage = sample;
  let clock;
  const loop = () => {
    frame++;
    if (P.clock) { if (!clock) { clock = document.createElement("div"); clock.style.cssText = "position:fixed;left:0;top:0;height:6px;width:384px;z-index:99;display:flex"; for (let i = 0; i < 16; i++) clock.append(Object.assign(document.createElement("i"), { style: "width:24px;height:6px" })); document.body.append(clock); } [...clock.children].forEach((c, i) => (c.style.background = (frame >> i) & 1 ? "#fff" : "#000")); }
    port.port2.postMessage(0); requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  const on = new Map();
  window.finger = (type, id, x, y) => {
    const at = type === "down" ? document.elementFromPoint(x, y) : on.get(id); if (!at) return;
    const target = at.isConnected ? at : document.querySelector(".ordine-viewport");
    if (type === "down") on.set(id, at);
    target.dispatchEvent(new PointerEvent("pointer" + type, { pointerId: id, pointerType: "touch", isPrimary: on.keys().next().value === id, button: type === "move" ? -1 : 0, buttons: type === "up" ? 0 : 1, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true }));
    if (type === "up") on.delete(id);
  };
  const next = () => new Promise((r) => requestAnimationFrame(r));
  window.glide = async (fingers, frames, hold = 0) => {
    for (const [id, x, y] of fingers) window.finger("down", id, x, y);
    if (hold) await new Promise((r) => setTimeout(r, hold));
    for (let i = 1; i <= frames; i++) { await next(); for (const [id, x, y, X, Y] of fingers) window.finger("move", id, x + ((X - x) * i) / frames, y + ((Y - y) * i) / frames); }
    await next(); for (const [id, , , X, Y] of fingers) window.finger("up", id, X, Y);
  };
})();
