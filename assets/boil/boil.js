(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  function start() {
    var el = document.getElementById('zanni-boil-config');
    if (!el) return;
    var cfg;
    try { cfg = JSON.parse(el.textContent); } catch (e) { return; }
    if (cfg.driver === 'smil') return;

    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    var clocks = [];
    ['text', 'stage', 'ui'].forEach(function (which) {
      var seeds = cfg[which];
      if (!seeds || seeds.length < 2) return;
      var nodes = [];
      ['', '-squiggle', '-fine', '-strong', '-erode'].forEach(function (v) {
        var f = document.getElementById('pixel-' + which + v);
        if (f) {
          var t = f.querySelector('feTurbulence');
          if (t) nodes.push(t);
        }
      });
      if (!nodes.length) return;
      var period = Math.max(1, Math.round((cfg.dur[which] || 1200) / seeds.length));
      clocks.push({ nodes: nodes, seeds: seeds, period: period, i: 0, timer: null });
    });
    if (!clocks.length) return;

    function tick(c) {
      c.i = (c.i + 1) % c.seeds.length;
      var v = String(c.seeds[c.i]);
      for (var j = 0; j < c.nodes.length; j++) {
        if (c.nodes[j].getAttribute('seed') !== v) c.nodes[j].setAttribute('seed', v);
      }
    }
    function run() {
      stop();
      clocks.forEach(function (c) { c.timer = setInterval(function () { tick(c); }, c.period); });
    }
    function stop() {
      clocks.forEach(function (c) { if (c.timer) { clearInterval(c.timer); c.timer = null; } });
    }

    document.addEventListener('visibilitychange', function () {
      document.hidden ? stop() : run();
    });
    if (!document.hidden) run();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
