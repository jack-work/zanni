(() => {
  const at = new WeakMap(), of = (e) => { if (!at.has(e)) at.set(e, { src: '', paused: true, ended: false, time: 0, got: undefined }); return at.get(e); };
  const tell = (e, ...names) => names.forEach((n) => e.dispatchEvent(new Event(n)));
  const own = (name, d) => Object.defineProperty(HTMLMediaElement.prototype, name, { configurable: true, ...d });
  const fetched = (e) => {
    const s = of(e);
    if (!s.src) return Promise.reject(new DOMException('no source', 'NotSupportedError'));
    s.got ??= (s.src.startsWith('blob:') ? Promise.resolve({ ok: true, blob: async () => ({ size: 1 }) }) : fetch(s.src)).then((r) => (r.ok ? r.blob() : Promise.reject(new DOMException('HTTP ' + r.status, 'NotSupportedError')))).then((b) => { if (!b.size) throw new DOMException('empty', 'NotSupportedError'); tell(e, 'loadedmetadata', 'loadeddata', 'canplay', 'canplaythrough'); });
    s.got.catch(() => tell(e, 'error'));
    return s.got;
  };
  own('src', { get() { return of(this).src; }, set(v) { Object.assign(of(this), { src: v ? String(new URL(v, document.baseURI)) : '', got: undefined, ended: false, time: 0 }); if (v) fetched(this).catch(() => {}); } });
  own('paused', { get() { return of(this).paused; } });
  own('ended', { get() { return of(this).ended; } });
  own('duration', { get() { return 1; } });
  own('currentTime', { get() { return of(this).time; }, set(v) { of(this).time = v; } });
  own('load', { writable: true, value() { if (of(this).src) fetched(this).catch(() => {}); } });
  own('pause', { writable: true, value() { const s = of(this); if (s.paused) return; s.paused = true; clearTimeout(s.end); tell(this, 'pause'); } });
  own('play', { writable: true, value() {
    const s = of(this);
    s.paused = false;
    return fetched(this).then(() => {
      tell(this, 'play', 'playing', 'timeupdate');
      s.end = setTimeout(() => { s.time = 1; s.paused = s.ended = true; tell(this, 'timeupdate', 'pause', 'ended'); }, 900);
    });
  } });
})();
