'use strict';

(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.zanni = root.zanni || {};
    root.zanni.filo = api;
  }
}(typeof self !== 'undefined' ? self : this, function () {

  var COMMIT_MS = 400;
  var KEY_PLAY_PAUSE = 179;
  var RATES = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  var SLEEP = [
    ['off', 'Off'], ['15', '15 min'], ['30', '30 min'], ['45', '45 min'], ['60', '60 min'],
    ['chapter', 'End of chapter']
  ];
  var SUBTITLE_SUFFIX = { loading: 'loading', error: 'unavailable', suppressed: 'audio only' };
  var SVG = 'http://www.w3.org/2000/svg';

  var ICONS = {
    play: [
      'M3 1h1v1h-1zM3 2h3v1h-3zM3 3h4v1h-4zM3 4h6v1h-6zM3 5h7v1h-7zM3 6h9v1h-9zM3 7h11v1h-11z',
      'M3 8h9v1h-9zM3 9h7v1h-7zM3 10h6v1h-6zM3 11h4v1h-4zM3 12h3v1h-3zM3 13h1v1h-1z'
    ].join(''),
    pause: 'M3 2h4v12h-4zM9 2h4v12h-4z',
    back: [
      'M6 1h1v1h-1zM5 2h2v1h-2zM4 3h10v1h-10zM5 4h2v1h-2zM14 4h1v1h-1zM6 5h1v1h-1zM15 5h1v6h-1z',
      'M1 7h1v4h-1zM2 11h1v1h-1zM14 11h1v1h-1zM3 12h1v1h-1zM13 12h1v1h-1zM4 13h2v1h-2z',
      'M11 13h2v1h-2zM6 14h5v1h-5z'
    ].join(''),
    fwd: [
      'M9 1h1v1h-1zM9 2h2v1h-2zM2 3h10v1h-10zM1 4h1v1h-1zM9 4h2v1h-2zM0 5h1v6h-1zM9 5h1v1h-1z',
      'M14 7h1v4h-1zM1 11h1v1h-1zM13 11h1v1h-1zM2 12h1v1h-1zM12 12h1v1h-1zM3 13h2v1h-2z',
      'M10 13h2v1h-2zM5 14h5v1h-5z'
    ].join(''),
    vol: [
      'M6 2h1v1h-1zM5 3h2v1h-2zM12 3h1v1h-1zM4 4h3v1h-3zM9 4h1v1h-1zM13 4h1v1h-1zM0 5h7v6h-7z',
      'M10 5h1v6h-1zM14 5h1v6h-1zM4 11h3v1h-3zM9 11h1v1h-1zM13 11h1v1h-1zM5 12h2v1h-2z',
      'M12 12h1v1h-1zM6 13h1v1h-1z'
    ].join(''),
    muted: [
      'M6 2h1v1h-1zM5 3h2v1h-2zM4 4h3v1h-3zM0 5h7v6h-7zM9 5h1v1h-1zM13 5h1v1h-1zM10 6h1v1h-1z',
      'M12 6h1v1h-1zM11 7h1v1h-1zM10 8h1v1h-1zM12 8h1v1h-1zM9 9h1v1h-1zM13 9h1v1h-1z',
      'M4 11h3v1h-3zM5 12h2v1h-2zM6 13h1v1h-1z'
    ].join(''),
    more: 'M6 2h3v3h-3zM6 7h3v3h-3zM6 12h3v3h-3z',
    full: [
      'M1 1h5v2h-5zM10 1h5v2h-5zM1 3h2v3h-2zM13 3h2v3h-2zM1 10h2v3h-2zM13 10h2v3h-2z',
      'M1 13h5v2h-5zM10 13h5v2h-5z'
    ].join(''),
    unfull: [
      'M4 1h2v3h-2zM10 1h2v3h-2zM1 4h5v2h-5zM10 4h5v2h-5zM1 10h5v2h-5zM10 10h5v2h-5z',
      'M4 12h2v3h-2zM10 12h2v3h-2z'
    ].join(''),
    pip: 'M1 2h14v1h-14zM1 12h14v1h-14zM1 3h1v9h-1zM14 3h1v9h-1zM7 7h6v4h-6z',
    expand: [
      'M7 4h2v1h-2zM6 5h4v1h-4zM5 6h2v1h-2zM9 6h2v1h-2zM4 7h2v1h-2zM10 7h2v1h-2zM3 8h2v1h-2z',
      'M11 8h2v1h-2zM2 9h2v1h-2zM12 9h2v1h-2zM1 10h2v1h-2zM13 10h2v1h-2z'
    ].join(''),
    collapse: [
      'M1 5h2v1h-2zM13 5h2v1h-2zM2 6h2v1h-2zM12 6h2v1h-2zM3 7h2v1h-2zM11 7h2v1h-2zM4 8h2v1h-2z',
      'M10 8h2v1h-2zM5 9h2v1h-2zM9 9h2v1h-2zM6 10h4v1h-4zM7 11h2v1h-2z'
    ].join(''),
    close: [
      'M2 2h2v1h-2zM12 2h2v1h-2zM3 3h2v1h-2zM11 3h2v1h-2zM4 4h2v1h-2zM10 4h2v1h-2zM5 5h2v1h-2z',
      'M9 5h2v1h-2zM6 6h4v1h-4zM7 7h2v1h-2zM6 8h4v1h-4zM5 9h2v1h-2zM9 9h2v1h-2zM4 10h2v1h-2z',
      'M10 10h2v1h-2zM3 11h2v1h-2zM11 11h2v1h-2zM2 12h2v1h-2zM12 12h2v1h-2z'
    ].join('')
  };
  var DOCK_STYLE = [
    'position', 'top', 'right', 'bottom', 'left', 'width', 'height', 'max-height', 'z-index',
    'display'
  ];

  function el(tag, cls, attrs) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    for (var k in attrs || {}) n.setAttribute(k, attrs[k]);
    return n;
  }

  function icon(name) {
    var s = document.createElementNS(SVG, 'svg');
    s.setAttribute('class', 'filo-icon');
    s.setAttribute('viewBox', '0 0 16 16');
    s.setAttribute('shape-rendering', 'crispEdges');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    var p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', ICONS[name]);
    s.appendChild(p);
    return s;
  }

  function setIcon(button, name) {
    var p = button.querySelector('path');
    if (p) p.setAttribute('d', ICONS[name]);
  }

  function levelSettable() {
    var probe = document.createElement('audio');
    probe.volume = 0.5;
    return probe.volume === 0.5;
  }

  function clock(t) {
    if (!isFinite(t) || t < 0) return '--:--';
    t = Math.floor(t);
    var h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    var mm = String(m).padStart(h ? 2 : 1, '0'), ss = String(s).padStart(2, '0');
    return h ? h + ':' + mm + ':' + ss : mm + ':' + ss;
  }

  function rateLabel(r) {
    return String(r).replace(/^0\./, '.') + '\u00D7';
  }

  var PREFERENCES_KEY = 'zanni.playback.v1';

  function cleanPreferences(value) {
    value = value || {};
    var validNumber = function (n, min, max) {
      return typeof n === 'number' && isFinite(n) && n >= min && n <= max;
    };
    var lang = value.captionLanguage;
    var validLanguage = typeof lang === 'string' && lang.length <= 35
      && /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(lang);
    return {
      version: 1,
      volume: validNumber(value.volume, 0, 1) ? value.volume : 1,
      muted: value.muted === true,
      rate: validNumber(value.rate, 0.25, 4) ? value.rate : 1,
      qualityCap: validNumber(value.qualityCap, 1, 16384) ? value.qualityCap : null,
      captionsEnabled: value.captionsEnabled === true,
      captionLanguage: validLanguage ? lang.toLowerCase() : ''
    };
  }

  function readPreferences() {
    try {
      var raw = localStorage.getItem(PREFERENCES_KEY);
      if (raw !== null) {
        var parsed = JSON.parse(raw);
        return cleanPreferences(parsed && parsed.version === 1 ? parsed : null);
      }
      var oldQuality = localStorage.getItem('juglar.quality') || '';
      var cap = /^(?:v)?([1-9][0-9]{2,4})$/.exec(oldQuality);
      var rate = Number(localStorage.getItem('juglar.speed')) || 1;
      return cleanPreferences({ rate: rate, qualityCap: cap ? Number(cap[1]) : null });
    } catch (_) { return cleanPreferences(); }
  }

  function writePreferences(patch) {
    var value = readPreferences();
    var KEYS = ['volume', 'muted', 'rate', 'qualityCap', 'captionsEnabled', 'captionLanguage'];
    KEYS.forEach(function (key) {
      if (patch && Object.prototype.hasOwnProperty.call(patch, key)) value[key] = patch[key];
    });
    value = cleanPreferences(value);
    var stored = false;
    try {
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify(value));
      stored = true;
    } catch (_) {}
    return { preferences: value, stored: stored };
  }

  function qualityPreference(list) {
    list = Array.isArray(list) ? list : [];
    var cap = readPreferences().qualityCap;
    var auto = list.filter(function (q) { return String(q.value) === 'auto'; })[0];
    var eligible = cap === null ? [] : list.filter(function (q) {
      return typeof q.height === 'number' && isFinite(q.height) && q.height > 0 && q.height <= cap;
    });
    eligible.sort(function (a, b) { return b.height - a.height; });
    return {
      value: eligible.length ? eligible[0].value
        : auto ? auto.value
        : list.length ? list[0].value : null,
      requestedCap: cap,
      resolvedHeight: eligible.length ? eligible[0].height : null,
      status: cap === null ? 'auto' : eligible.length ? 'resolved' : 'unsupported'
    };
  }

  function preferredQuality(list) { return qualityPreference(list).value; }

  function preferredCaption(list) {
    var prefs = readPreferences();
    if (!prefs.captionsEnabled || !prefs.captionLanguage) return null;
    var matches = (Array.isArray(list) ? list : []).filter(function (s) {
      return typeof s.language === 'string' && s.language.toLowerCase() === prefs.captionLanguage;
    });
    return matches.length === 1 ? matches[0].id : null;
  }

  function vttTime(s) {
    var p = s.trim().split(':').map(Number);
    return p.reduce(function (a, b) { return a * 60 + b; }, 0);
  }

  function parseVtt(text, base) {
    var cues = [];
    text.replace(/\r/g, '').split(/\n\n+/).forEach(function (block) {
      var lines = block.split('\n');
      for (var i = 0; i < lines.length; i++) {
        var m = /^([\d:.]+)\s+-->\s+([\d:.]+)/.exec(lines[i]);
        if (!m || !lines[i + 1]) continue;
        var url = new URL(lines[i + 1].trim(), base);
        var xywh = /#xywh=(\d+),(\d+),(\d+),(\d+)$/.exec(url.href);
        var cue = { start: vttTime(m[1]), end: vttTime(m[2]), url: url.href.replace(/#.*$/, '') };
        if (xywh) { cue.x = +xywh[1]; cue.y = +xywh[2]; cue.w = +xywh[3]; cue.h = +xywh[4]; }
        cues.push(cue);
        break;
      }
    });
    return cues;
  }

  function typing(path) {
    for (var i = 0; i < path.length; i++) {
      var n = path[i];
      if (!n || !n.tagName) continue;
      if (n.isContentEditable || n.tagName === 'TEXTAREA' || n.tagName === 'SELECT') return true;
      if (n.tagName === 'INPUT' && n.type !== 'range') return true;
    }
    return false;
  }

  function keyAction(e, o) {
    var k = e.key;
    if (e.altKey || e.ctrlKey) {
      if (e.metaKey || e.shiftKey) return null;
      if (e.code === 'KeyH') return ['skip', -o.fine];
      if (e.code === 'KeyL') return ['skip', o.fine];
      return null;
    }
    if (e.metaKey) return null;
    var playPause = k === ' ' || k === 'Enter' || k === 'MediaPlayPause';
    if (playPause || e.keyCode === KEY_PLAY_PAUSE) return ['toggle'];
    if (k === 'h') return ['skip', -o.step];
    if (k === 'l') return ['skip', o.step];
    if (k === 'H') return ['skip', -o.big];
    if (k === 'L') return ['skip', o.big];
    if (k === 'ArrowLeft') return ['skip', e.shiftKey ? -o.big : -o.step];
    if (k === 'ArrowRight') return ['skip', e.shiftKey ? o.big : o.step];
    if (k === 'MediaRewind') return ['skip', -o.big];
    if (k === 'MediaFastForward') return ['skip', o.big];
    if (k === 'ArrowUp') return ['showBar', true];
    if (k === 'ArrowDown') return ['showBar', false];
    if (k === '^' || k === 'Home') return ['seekFraction', 0];
    if (k === '$' || k === 'End') return ['seekFraction', 1];
    if (k === '[' || k === 'PageUp') return ['chapter', -1];
    if (k === ']' || k === 'PageDown') return ['chapter', 1];
    if (k === '<') return ['stepRate', -1];
    if (k === '>') return ['stepRate', 1];
    if (k === 'm') return ['mute'];
    if (k === 'f') return ['fullscreen'];
    if (k === '?') return ['help'];
    if (/^[0-9]$/.test(k)) return ['seekFraction', Number(k) / 10];
    return null;
  }

  function shortcuts(o) {
    return [
      ['Space, Enter', 'Play or pause'],
      ['h  l', 'Back or forward ' + o.step + ' s'],
      ['\u2190  \u2192', 'Back or forward ' + o.step + ' s'],
      ['H  L', 'Back or forward ' + o.big + ' s'],
      ['Alt+h  Alt+l', 'Back or forward ' + o.fine + ' s'],
      ['0 \u2013 9', 'Jump to 0 \u2013 90%'],
      ['^  $', 'Start, end'],
      ['[  ]', 'Previous, next chapter'],
      ['<  >', 'Slower, faster'],
      ['m', 'Mute'],
      ['f', 'Fullscreen'],
      ['\u2191  \u2193', 'Show, hide the controls'],
      ['?', 'These keys'],
      ['Esc', 'Close a menu']
    ];
  }

  function watchModality() {
    var html = document.documentElement;
    if (html.hasAttribute('data-zanni-modality')) return;
    html.setAttribute('data-zanni-modality', '');
    var point = function () { html.classList.add('zanni-pointing'); };
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) point();
    document.addEventListener('pointerdown', point, true);
    document.addEventListener('keydown', function () {
      html.classList.remove('zanni-pointing');
    }, true);
  }

  function hasBoil() {
    return !!document.getElementById('pixel-ui');
  }

  function attach(media, opts) {
    if (!media || !/^(VIDEO|AUDIO)$/.test(media.tagName)) return null;
    watchModality();
    if (media.filo) return media.filo;
    opts = opts || {};
    var o = {
      step: opts.step || 10,
      big: opts.big || 30,
      fine: opts.fine || 1,
      globalKeys: !!opts.globalKeys,
      tvKeys: !!opts.tvKeys,
      rates: opts.rates || RATES,
      boil: opts.boil !== false
    };
    var item = {
      title: opts.title || '', chapters: opts.chapters || [], duration: opts.duration || 0,
      kind: opts.kind || (media.tagName === 'AUDIO' ? 'audio' : 'video')
    };
    var qualities = opts.qualities || [];
    var quality = opts.quality == null ? null : String(opts.quality);
    var audioMode = function () { return item.kind === 'audio'; };
    var docked = false, dockSaved = null, barSkin = !!opts.bar, tvFocus = !!opts.tvKeys;
    var barred = function () { return barSkin && !docked && fullscreenElement() !== box; };
    var autohide = function () {
      if (docked || barred()) return 0;
      if (opts.autohide == null) return audioMode() ? 0 : 2500;
      return opts.autohide;
    };

    var parent = media.parentElement;
    var created = !(parent && parent.hasAttribute('data-filo') && parent !== media);
    var box = created ? el('div') : parent;
    var home = { parent: parent, next: media.nextSibling };
    var hadControls = media.hasAttribute('controls');
    var own = media, audio = null, audioSrc = null, unlocked = false;
    var background = opts.background || null, filoPaused = false, ownPausedAt = 0;
    var subtitleItemId = null, subtitles = [], subtitleId = null, subtitleState = 'off';
    var subtitleMode = opts.subtitleMode === 'native' ? 'native' : 'sidecar';
    var subtitleTracks = [], subtitleNative = [], subtitleReloading = false, subtitlePositions = [];
    var preferencesRestored = false;
    var subtitleFallbackTimer = null, subtitleFallbackAttempts = Object.create(null);
    var applyingSubtitles = false;
    var session = opts.session && typeof navigator !== 'undefined' && navigator.mediaSession
      ? navigator.mediaSession : null;
    var artwork = opts.artwork || null;
    if (created) {
      parent.insertBefore(box, media);
      box.appendChild(media);
    }
    media.removeAttribute('controls');

    function button(cls, label, iconName) {
      var b = el('button', 'filo-button ' + cls,
        { type: 'button', 'aria-label': label, title: label });
      if (iconName) b.appendChild(icon(iconName));
      return b;
    }

    function skipButton(cls, dir, n) {
      var label = (dir < 0 ? 'Back ' : 'Forward ') + n + ' seconds';
      var b = button(cls, label, dir < 0 ? 'back' : 'fwd');
      var s = el('span', 'filo-n', { 'aria-hidden': 'true' });
      s.textContent = String(n);
      b.appendChild(s);
      return b;
    }

    var $ = {
      top: el('div', 'filo-top'),
      art: el('div', 'filo-art', { 'aria-hidden': 'true' }),
      kicker: el('div', 'filo-kicker'),
      title: el('div', 'filo-title'),
      chapter: el('div', 'filo-chapter', { 'aria-live': 'polite' }),
      center: el('div', 'filo-center'),
      bigBack: skipButton('filo-big filo-big-back', -1, o.step),
      bigPlay: button('filo-big filo-big-play', 'Play', 'play'),
      bigFwd: skipButton('filo-big filo-big-fwd', 1, o.step),
      chrome: el('div', 'filo-chrome'),
      track: el('div', 'filo-track',
        { role: 'slider', tabindex: '0', 'aria-label': 'Seek', 'aria-valuemin': '0' }),
      rail: el('div', 'filo-rail'),
      wave: el('canvas', 'filo-wave', { 'aria-hidden': 'true' }),
      waveLit: el('canvas', 'filo-wave filo-wave-lit', { 'aria-hidden': 'true' }),
      buffers: el('div', 'filo-buffers'),
      played: el('div', 'filo-played'),
      ticks: el('div', 'filo-ticks'),
      head: el('div', 'filo-head'),
      thumb: el('div', 'filo-thumb'),
      at: el('div', 'filo-at'),
      ghost: el('div', 'filo-ghost'),
      flag: el('div', 'filo-flag', { 'aria-hidden': 'true' }),
      frame: el('div', 'filo-frame'),
      flagTime: el('span', 'filo-flag-time'),
      flagChapter: el('span', 'filo-flag-chapter'),
      row: el('div', 'filo-row'),
      play: button('filo-play', 'Play', 'play'),
      backBig: skipButton('filo-back-big', -1, o.big),
      back: skipButton('filo-back', -1, o.step),
      fwd: skipButton('filo-fwd', 1, o.step),
      fwdBig: skipButton('filo-fwd-big', 1, o.big),
      volume: el('div', 'filo-volume'),
      sound: button('filo-sound', 'Volume', 'vol'),
      soundBox: el('div', 'filo-sound-box', { role: 'group', 'aria-label': 'Volume', hidden: '' }),
      mute: button('filo-mute', 'Mute', 'vol'),
      level: el('input', 'filo-level',
        { type: 'range', min: '0', max: '1', step: '0.05', 'aria-label': 'Volume' }),
      elapsed: el('span', 'filo-elapsed'),
      sep: el('span', 'filo-sep', { 'aria-hidden': 'true' }),
      total: el('span', 'filo-total'),
      remaining: el('span', 'filo-remaining'),
      now: el('span', 'filo-now'),
      gap: el('span', 'filo-gap'),
      more: button('filo-more', 'Settings', 'more'),
      full: button('filo-full', 'Fullscreen', 'full'),
      pip: button('filo-pip', 'Picture in picture', 'pip'),
      expand: button('filo-expand', 'Open the player', 'expand'),
      close: button('filo-close', 'Close', 'close'),
      extras: el('div', 'filo-extras'),
      speed: el('button', 'filo-chip filo-speed', { type: 'button' }),
      sleep: el('button', 'filo-chip filo-sleep', { type: 'button' }),
      collapse: button('filo-collapse', 'Minimise the player', 'collapse'),
      menu: el('div', 'filo-menu', { role: 'menu', 'aria-label': 'Settings', hidden: '' }),
      help: el('div', 'filo-help',
        { role: 'dialog', 'aria-label': 'Keyboard shortcuts', hidden: '' }),
      subtitleNotice: el('div', 'filo-subtitle-notice', { hidden: '', 'aria-hidden': 'true' }),
      status: el('div', 'filo-status', { role: 'status', 'aria-live': 'polite' })
    };
    $.more.setAttribute('aria-haspopup', 'menu');
    $.more.setAttribute('aria-expanded', 'false');
    $.sep.textContent = ' / ';
    $.bigBack.tabIndex = -1;
    $.bigPlay.tabIndex = -1;
    $.bigFwd.tabIndex = -1;
    $.top.append($.kicker, $.title, $.chapter);
    $.extras.append($.speed, $.sleep, $.collapse);
    $.center.append($.bigBack, $.bigPlay, $.bigFwd);
    $.flag.append($.frame, $.flagTime, $.flagChapter);
    $.rail.append($.buffers, $.played, $.wave, $.waveLit, $.ticks);
    $.head.append($.thumb);
    $.at.append($.ghost, $.flag);
    $.track.append($.rail, $.head, $.at);
    var levelled = levelSettable();
    if (levelled) {
      $.sound.setAttribute('aria-expanded', 'false');
      $.soundBox.append($.mute, $.level);
      $.volume.append($.sound, $.soundBox);
    } else $.volume.append($.mute);
    $.row.append($.play, $.backBig, $.back, $.fwd, $.fwdBig, $.volume, $.elapsed, $.sep, $.total,
      $.remaining, $.now, $.gap, $.more, $.pip, $.full, $.expand, $.close, $.extras);
    $.chrome.append($.track, $.row);
    var built = [$.art, $.top, $.center, $.chrome, $.menu, $.help, $.subtitleNotice, $.status];
    built.forEach(function (n) { box.appendChild(n); });
    box.classList.add('filo');
    if (opts.fill) box.classList.add('filo-fill');

    var pending = null, commitTimer = null, hideTimer = null, sleepTimer = null;
    var dragging = false, active = true, lastPointer = 'mouse', swallow = false;
    var sleepMode = 'off', chapterIndex = -2, lastSecond = -1, lastDuration = -1;
    var thumbs = [], thumbsUrl = null, menuView = null, menuReturn = null;
    var wave = null, waveObserver = null;
    var listeners = [];

    function on(target, type, fn, options) {
      target.addEventListener(type, fn, options);
      listeners.push([target, type, fn, options]);
    }

    function emit(type, detail) {
      box.dispatchEvent(new CustomEvent(type, { bubbles: true, detail: detail }));
    }

    function duration() {
      var d = media.duration;
      return isFinite(d) && d > 0 ? d : item.duration || 0;
    }

    function clamp(t) {
      var d = duration();
      return Math.max(0, d ? Math.min(t, d) : t);
    }

    function frac(t) {
      var d = duration();
      return d ? Math.max(0, Math.min(1, t / d)) : 0;
    }

    function chapterAt(t) {
      var ch = item.chapters, i = -1;
      for (var j = 0; j < ch.length; j++) if (ch[j].start <= t) i = j;
      return i;
    }

    function chapterLabel(t) {
      var i = chapterAt(t);
      return i >= 0 ? item.chapters[i].title || '' : '';
    }

    function placeFill(f) {
      $.played.style.transform = 'scaleX(' + f + ')';
      $.head.style.transform = 'translateX(' + (f * 100) + '%)';
      if (wave) $.waveLit.style.clipPath = 'inset(0 ' + ((1 - f) * 100) + '% 0 0)';
    }

    function drawWave() {
      if (!wave || !box.classList.contains('filo-waved')) return;
      var w = $.rail.clientWidth, h = $.rail.clientHeight;
      if (!w || !h) return;
      var dpr = window.devicePixelRatio || 1;
      var cs = getComputedStyle($.wave), lit = getComputedStyle($.waveLit);
      [[$.wave, cs.color], [$.waveLit, lit.color]].forEach(function (pair) {
        var c = pair[0];
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
        var g = c.getContext('2d');
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);
        g.fillStyle = pair[1];
        var step = 4, bars = Math.max(1, Math.floor(w / step));
        for (var k = 0; k < bars; k++) {
          var a = Math.floor(k * wave.length / bars);
          var z = Math.max(a + 1, Math.floor((k + 1) * wave.length / bars));
          var v = 0;
          for (var j = a; j < z; j++) if (wave[j] > v) v = wave[j];
          var bh = Math.max(1, Math.round(Math.sqrt(v / 255) * h));
          g.fillRect(k * step, Math.round((h - bh) / 2), step - 1, bh);
        }
      });
      placeFill(frac(pending != null ? pending : media.currentTime || 0));
    }

    function setWave(list) {
      var level = function (v) { return Math.max(0, Math.min(255, Number(v) || 0)); };
      wave = Array.isArray(list) && list.length ? list.map(level) : null;
      box.classList.toggle('filo-waved', !!wave);
      if (wave) drawWave();
    }

    function paintTicks() {
      $.ticks.textContent = '';
      var d = duration();
      if (!d) return;
      item.chapters.forEach(function (c) {
        if (c.start <= 0 || c.start >= d) return;
        var t = el('span', 'filo-tick');
        t.style.left = (c.start / d * 100) + '%';
        $.ticks.append(t);
      });
    }

    function paintBuffered() {
      var d = duration(), b = media.buffered;
      $.buffers.textContent = '';
      if (!d || !b) return;
      for (var i = 0; i < b.length; i++) {
        var s = el('span', 'filo-buffered');
        var from = frac(b.start(i)), to = frac(b.end(i));
        s.style.transform = 'translateX(' + (from * 100) + '%) scaleX(' + (to - from) + ')';
        $.buffers.append(s);
      }
    }

    function sizeClocks() {
      var d = duration();
      if (d === lastDuration) return;
      lastDuration = d;
      lastSecond = -1;
      var w = Math.max(4, clock(d).length) + 'ch';
      [$.elapsed, $.total].forEach(function (n) { n.style.width = w; });
      $.remaining.style.width = 'calc(' + w + ' + 1ch)';
      $.total.textContent = clock(d);
      $.track.setAttribute('aria-valuemax', String(Math.round(d)));
      paintTicks();
    }

    function paintChapter(t) {
      var i = chapterAt(t);
      if (i === chapterIndex) return;
      if (sleepMode === 'chapter' && chapterIndex >= 0 && i > chapterIndex) sleepNow();
      chapterIndex = i;
      var c = i >= 0 ? item.chapters[i].title || '' : '';
      $.chapter.textContent = c;
      $.now.textContent = c;
      sessionMeta();
    }

    function paint() {
      var t = media.currentTime || 0, d = duration();
      sizeClocks();
      if (pending == null && !dragging) placeFill(frac(t));
      paintChapter(t);
      var s = Math.floor(t);
      if (s === lastSecond) return;
      lastSecond = s;
      $.elapsed.textContent = clock(t);
      $.remaining.textContent = d ? '-' + clock(Math.max(0, d - t)) : '--:--';
      var c = chapterLabel(t);
      $.track.setAttribute('aria-valuenow', String(s));
      $.track.setAttribute('aria-valuetext', clock(t) + ' of ' + clock(d) + (c ? ', ' + c : ''));
    }

    function paintPlay() {
      var paused = media.paused;
      var label = paused ? 'Play' : 'Pause';
      [$.play, $.bigPlay].forEach(function (b) {
        setIcon(b, paused ? 'play' : 'pause');
        b.setAttribute('aria-label', label);
        b.title = label;
      });
      box.classList.toggle('filo-paused', paused);
      if (session) session.playbackState = paused ? 'paused' : 'playing';
      sessionPosition();
      if (paused) wake();
      else armHide();
    }

    function sessionMeta() {
      if (!session || typeof MediaMetadata !== 'function') return;
      var art = artwork || own.poster;
      var current = chapterIndex >= 0 && item.chapters[chapterIndex];
      var c = current ? current.title || '' : '';
      session.metadata = new MediaMetadata({
        title: item.title,
        artist: c,
        artwork: art ? [{ src: new URL(art, location.href).href }] : []
      });
    }

    function sessionPosition() {
      if (!session || !session.setPositionState) return;
      var d = duration(), t = media.currentTime || 0;
      if (!(d > 0) || !isFinite(d)) return;
      try {
        session.setPositionState({
          duration: d, playbackRate: media.playbackRate || 1, position: Math.max(0, Math.min(t, d))
        });
      } catch (e) {}
    }

    function sessionActions(clear) {
      if (!session) return;
      var chapters = !clear && item.chapters.length > 1;
      var acts = {
        play: function () { if (media.paused) toggle(); },
        pause: function () { if (!media.paused) toggle(); },
        seekbackward: function (d) { seekBy(-((d && d.seekOffset) || o.step)); },
        seekforward: function (d) { seekBy((d && d.seekOffset) || o.step); },
        seekto: function (d) { if (d && d.seekTime != null) seekTo(d.seekTime); },
        previoustrack: chapters ? function () { chapter(-1); } : null,
        nexttrack: chapters ? function () { chapter(1); } : null
      };
      Object.keys(acts).forEach(function (a) {
        try { session.setActionHandler(a, clear ? null : acts[a]); } catch (e) {}
      });
    }

    function hidden() {
      return document.visibilityState === 'hidden';
    }

    function unlock() {
      if (!background || unlocked) return;
      if (!audio) {
        audio = el('audio', 'filo-background', { playsinline: '', preload: 'none', hidden: '' });
        box.appendChild(audio);
        follow(audio);
      }
      if (audioSrc !== background.src) {
        audioSrc = background.src;
        audio.src = audioSrc;
      }
      unlocked = true;
      var p = audio.play();
      audio.pause();
      if (p && p.catch) p.catch(function () {});
    }

    function playingNow() {
      return !own.paused || (!filoPaused && Date.now() - ownPausedAt < 1500);
    }

    function toBackground() {
      if (!background || !unlocked || media !== own || !playingNow()) return;
      if (background.type && audio.canPlayType && !audio.canPlayType(background.type)) return;
      var t = own.currentTime || 0;
      if (audioSrc !== background.src) {
        audioSrc = background.src;
        audio.src = audioSrc;
      }
      audio.currentTime = t;
      audio.playbackRate = own.playbackRate;
      audio.volume = own.volume;
      audio.muted = own.muted;
      var settle = function () {
        if (Math.abs((audio.currentTime || 0) - t) > 1) audio.currentTime = t;
      };
      audio.addEventListener('loadedmetadata', settle, { once: true });
      var take = function () {
        if (!hidden()) { audio.pause(); return; }
        media = audio;
        own.pause();
        lastSecond = -1;
        paint();
        paintPlay();
        applySubtitles();
        emit('filo:background', { on: true, at: t });
      };
      var p = audio.play();
      if (p && p.then) p.then(take, function () {});
      else take();
    }

    function toForeground() {
      if (media !== audio || !audio) return;
      var t = audio.currentTime || 0, wasPlaying = !audio.paused;
      media = own;
      audio.pause();
      own.currentTime = t;
      own.playbackRate = audio.playbackRate;
      if (wasPlaying) {
        var p = own.play();
        if (p && p.catch) p.catch(function () { say('Tap play'); wake(); });
      }
      lastSecond = -1;
      paint();
      paintPlay();
      applySubtitles();
      emit('filo:background', { on: false, at: t });
    }

    function paintVolume() {
      var silent = media.muted || media.volume === 0;
      setIcon($.mute, silent ? 'muted' : 'vol');
      setIcon($.sound, silent ? 'muted' : 'vol');
      $.mute.setAttribute('aria-label', silent ? 'Unmute' : 'Mute');
      $.mute.title = silent ? 'Unmute' : 'Mute';
      $.level.value = String(media.muted ? 0 : media.volume);
      box.classList.toggle('filo-muted', silent);
    }

    function paintFull() {
      var full = fullscreenElement() === box;
      paintSkin();
      if (full) wake();
      box.classList.toggle('filo-fullscreen', full);
      setIcon($.full, full ? 'unfull' : 'full');
      var label = full ? 'Exit fullscreen' : 'Fullscreen';
      $.full.setAttribute('aria-label', label);
      $.full.title = label;
    }

    function paintKind() {
      var audio = audioMode();
      box.classList.toggle('filo-audio', audio);
      box.classList.toggle('filo-video', !audio);
      [$.bigBack, $.bigPlay, $.bigFwd].forEach(function (b) {
        b.classList.toggle('boil-ui', !audio && o.boil && hasBoil());
      });
      $.full.tabIndex = audio ? -1 : 0;
      $.pip.hidden = audio || !pipSupported();
    }

    function frameAt(t) {
      for (var i = 0; i < thumbs.length; i++) {
        if (t >= thumbs[i].start && t < thumbs[i].end) return thumbs[i];
      }
      return null;
    }

    function paintFrame(t) {
      var c = audioMode() ? null : frameAt(t);
      box.classList.toggle('filo-framed', !!c);
      if (!c) return;
      var s = $.frame.style;
      s.backgroundImage = 'url("' + c.url.replace(/"/g, '%22') + '")';
      if (c.w) {
        s.width = c.w + 'px';
        s.height = c.h + 'px';
        s.backgroundPosition = (-c.x) + 'px ' + (-c.y) + 'px';
      }
    }

    function preview(t, label, follow) {
      var f = frac(t);
      box.classList.add('filo-previewing');
      $.at.style.transform = 'translateX(' + (f * 100) + '%)';
      $.flag.style.translate = (f < 0.12 ? '-12%' : f > 0.88 ? '-88%' : '-50%') + ' 0';
      $.flagTime.textContent = label || clock(t);
      $.flagChapter.textContent = label ? clock(t) : chapterLabel(t);
      paintFrame(t);
      if (follow) placeFill(f);
    }

    function endPreview() {
      box.classList.remove('filo-previewing', 'filo-held');
    }

    function commit(t) {
      clearTimeout(commitTimer);
      commitTimer = null;
      pending = null;
      var from = media.currentTime || 0, to = clamp(t);
      media.currentTime = to;
      endPreview();
      lastSecond = -1;
      placeFill(frac(to));
      paint();
      armHide();
      emit('filo:seek', { from: from, to: to });
    }

    function seekBy(dt) { seekTo((media.currentTime || 0) + dt); }
    function seekTo(t) {
      clearTimeout(commitTimer);
      pending = null;
      commit(t);
    }

    function seekFraction(f) {
      var d = duration();
      if (!d) return;
      seekTo(Math.max(0, Math.min(1, f)) * d);
    }

    function skip(s) {
      var base = pending == null ? media.currentTime || 0 : pending;
      pending = clamp(base + s);
      box.classList.add('filo-held');
      var delta = pending - (media.currentTime || 0);
      preview(pending, (delta < 0 ? '\u2212' : '+') + clock(Math.abs(delta)), true);
      clearTimeout(commitTimer);
      commitTimer = setTimeout(function () { commit(pending); }, COMMIT_MS);
    }

    function chapter(dir) {
      var ch = item.chapters;
      if (!ch.length) return;
      var t = pending == null ? media.currentTime || 0 : pending;
      var i = chapterAt(t);
      if (dir < 0 && i >= 0 && t - ch[i].start > 3) return seekTo(ch[i].start);
      var j = Math.max(0, Math.min(ch.length - 1, i + (dir < 0 ? -1 : 1)));
      seekTo(ch[j].start);
    }

    function say(text) {
      $.status.textContent = text;
    }

    function toggle() {
      unlock();
      if (media.paused) {
        var p = media.play();
        if (p && p.catch) p.catch(function (e) {
          var blocked = e && e.name === 'NotAllowedError';
          say(blocked ? 'Tap play' : (e && e.message) || 'Playback failed');
          wake();
        });
      } else {
        filoPaused = true;
        media.pause();
      }
    }

    function rememberPreferences(patch) {
      if (opts.preferences === false) return null;
      var saved = writePreferences(patch);
      emit('filo:preferences',
        { source: 'user', preferences: saved.preferences, stored: saved.stored });
      return saved;
    }

    function rate(r, source) {
      r = Number(r);
      if (!(r > 0)) return media.playbackRate;
      media.playbackRate = r;
      media.defaultPlaybackRate = r;
      if (menuView) renderMenu(menuView);
      if (source === 'user') rememberPreferences({ rate: r });
      emit('filo:rate', { rate: r, source: source || 'programmatic' });
      return r;
    }

    function stepRate(dir) {
      var i = o.rates.indexOf(media.playbackRate);
      if (i < 0) i = o.rates.indexOf(1);
      var next = o.rates[Math.max(0, Math.min(o.rates.length - 1, i + dir))];
      rate(next, 'user');
      say(rateLabel(next));
    }

    function sleepNow() {
      clearTimeout(sleepTimer);
      sleepTimer = null;
      filoPaused = true;
      media.pause();
      sleepMode = 'off';
      paintChips();
      say('Sleep timer stopped playback');
      emit('filo:sleep', { mode: 'off', fired: true });
    }

    function setSleep(mode) {
      clearTimeout(sleepTimer);
      sleepTimer = null;
      sleepMode = mode;
      if (/^\d+$/.test(mode)) sleepTimer = setTimeout(sleepNow, Number(mode) * 60000);
      paintChips();
      emit('filo:sleep', { mode: mode, fired: false });
    }

    function wake() {
      if (!active) {
        active = true;
        box.classList.add('filo-active');
        emit('filo:bar', { shown: true });
      }
      armHide();
      positionSubtitles();
    }

    function rest() {
      clearTimeout(hideTimer);
      if (!active) return;
      active = false;
      box.classList.remove('filo-active');
      positionSubtitles();
      emit('filo:bar', { shown: false });
    }

    function holding() {
      var focused = tvFocus && $.chrome.contains(document.activeElement);
      return dragging || pending != null || !$.menu.hidden || !$.help.hidden ||
        !$.soundBox.hidden || focused;
    }

    function armHide() {
      clearTimeout(hideTimer);
      var ms = autohide();
      if (!ms || media.paused || holding()) return;
      hideTimer = setTimeout(function () { if (!holding() && !media.paused) rest(); }, ms);
    }

    function showBar(v) {
      if (v) wake();
      else rest();
    }

    function controls(v) {
      var shown = v == null ? !active : !!v;
      closeMenu();
      sound(false);
      help(false);
      tvFocus = shown;
      box.classList.toggle('filo-tv-focus', shown);
      showBar(shown);
      if (shown) $.track.focus({ preventScroll: true });
      else if (box.contains(document.activeElement)) document.activeElement.blur();
    }

    function remoteKey(key) {
      if (!/^(ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Enter)$/.test(key)) return false;
      if (!box.contains(document.activeElement)) $.track.focus({ preventScroll: true });
      var target = document.activeElement;
      var event = new KeyboardEvent('keydown', { key: key, bubbles: true, cancelable: true });
      event.filoRemote = true;
      event.filoOwned = true;
      box.classList.add('filo-tv-focus');
      return !target.dispatchEvent(event);
    }

    function back() {
      if (dismiss()) return true;
      if (active && tvFocus) { controls(false); return true; }
      return false;
    }

    function fullscreenElement() {
      return document.fullscreenElement || document.webkitFullscreenElement || null;
    }

    function fullscreen(v) {
      var isFull = fullscreenElement() === box;
      var want = v == null ? !isFull : !!v;
      if (want === isFull) return;
      if (want && docked) dock(false);
      if (want) {
        var req = box.requestFullscreen || box.webkitRequestFullscreen;
        if (req) {
          var p = req.call(box);
          if (p && p.catch) p.catch(function () {});
        } else if (own.webkitEnterFullscreen) own.webkitEnterFullscreen();
      } else {
        var exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) {
          var q = exit.call(document);
          if (q && q.catch) q.catch(function () {});
        }
      }
    }

    function pipSupported() {
      var capable = (document.pictureInPictureEnabled && own.requestPictureInPicture)
        || !!own.webkitSetPresentationMode;
      return own.tagName === 'VIDEO' && capable;
    }

    function pip(v) {
      var on = document.pictureInPictureElement === own
        || own.webkitPresentationMode === 'picture-in-picture';
      var want = v == null ? !on : !!v;
      if (want === on) return;
      if (own.requestPictureInPicture && document.pictureInPictureEnabled) {
        var p = want ? own.requestPictureInPicture() : document.exitPictureInPicture();
        if (p && p.catch) p.catch(function () {});
      } else if (own.webkitSetPresentationMode) {
        own.webkitSetPresentationMode(want ? 'picture-in-picture' : 'inline');
      }
    }

    function paintSkin() {
      var theater = barred() && audioMode();
      box.classList.toggle('filo-barskin', docked || (barred() && !theater));
      box.classList.toggle('filo-barred', barred() && !theater);
      box.classList.toggle('filo-theater', theater);
      if (theater && $.more.parentNode !== $.extras) $.extras.insertBefore($.more, $.collapse);
      if (!theater && $.more.parentNode !== $.row) $.row.insertBefore($.more, $.pip);
      if (wave) drawWave();
    }

    function paintArt() {
      $.art.textContent = '';
      if (artwork) {
        $.art.append(el('img', null, { src: artwork, alt: '' }));
        return;
      }
      var mark = el('span');
      mark.textContent = (item.title.trim().split(/\s+/)[0] || '').slice(0, 3);
      $.art.append(mark);
    }

    function paintChips() {
      $.speed.textContent = rateLabel(media.playbackRate);
      $.speed.setAttribute('aria-label', 'Speed ' + rateLabel(media.playbackRate));
      var s = sleepMode === 'off' ? 'off' : sleepMode === 'chapter' ? 'chapter' : sleepMode + 'm';
      $.sleep.textContent = 'sleep \u00b7 ' + s;
      $.sleep.setAttribute('aria-label', 'Sleep ' + sleepLabel());
    }

    function dockHeight() {
      return window.matchMedia && window.matchMedia('(max-width: 600px)').matches ? 64 : 72;
    }

    function dock(v) {
      var want = v == null ? !docked : !!v;
      if (want === docked) return;
      var s = box.style;
      if (want) {
        document.documentElement.style.setProperty('--filo-dock-height', dockHeight() + 'px');
        dockSaved = DOCK_STYLE.map(function (k) {
          return [k, s.getPropertyValue(k), s.getPropertyPriority(k)];
        });
        s.setProperty('position', 'fixed');
        s.setProperty('top', 'auto');
        s.setProperty('right', '0');
        s.setProperty('bottom', '0');
        s.setProperty('left', '0');
        s.setProperty('width', 'auto');
        s.setProperty('height', 'var(--filo-dock-height)');
        s.setProperty('max-height', 'none');
        s.setProperty('z-index', 'var(--filo-dock-z, 50)');
        s.setProperty('display', 'grid');
        if (fullscreenElement() === box) fullscreen(false);
        closeMenu();
        sound(false);
        help(false);
        docked = true;
        box.classList.add('filo-docked');
        paintSkin();
        wake();
      } else {
        restoreDock();
        armHide();
      }
      positionSubtitles();
      emit('filo:dock', { on: docked });
    }

    function restoreDock() {
      if (!docked) return;
      var s = box.style;
      (dockSaved || []).forEach(function (d) {
        if (d[1]) s.setProperty(d[0], d[1], d[2]);
        else s.removeProperty(d[0]);
      });
      dockSaved = null;
      docked = false;
      box.classList.remove('filo-docked');
      paintSkin();
      document.documentElement.style.removeProperty('--filo-dock-height');
    }

    function mute(source) {
      if (media.muted || media.volume === 0) {
        media.muted = false;
        if (media.volume === 0) media.volume = 1;
      } else media.muted = true;
      paintVolume();
      if (source === 'user') rememberPreferences({ volume: media.volume, muted: media.muted });
    }

    function menuItem(label, value, onPick, opts2) {
      var role = (opts2 && opts2.radio) ? 'menuitemradio' : 'menuitem';
      var b = el('button', 'filo-menu-item', { type: 'button', role: role });
      var l = el('span', 'filo-menu-label');
      l.textContent = label;
      b.appendChild(l);
      if (value != null) {
        var v = el('span', 'filo-menu-value');
        v.textContent = value;
        b.appendChild(v);
      }
      if (opts2 && opts2.radio) b.setAttribute('aria-checked', opts2.checked ? 'true' : 'false');
      if (opts2 && opts2.sub) b.classList.add('filo-menu-sub');
      b.addEventListener('click', function (e) { e.stopPropagation(); onPick(); });
      return b;
    }

    function qualityLabel() {
      for (var i = 0; i < qualities.length; i++) {
        if (String(qualities[i].value) === quality) return qualities[i].label;
      }
      return qualities.length ? qualities[0].label : '';
    }

    function sleepLabel() {
      for (var i = 0; i < SLEEP.length; i++) if (SLEEP[i][0] === sleepMode) return SLEEP[i][1];
      return 'Off';
    }

    function renderMenu(view) {
      var focusFirst = $.menu.contains(document.activeElement);
      menuView = view;
      $.menu.textContent = '';
      if (view === 'root') {
        var sub = function (label, value, view) {
          $.menu.append(menuItem(label, value, function () { openView(view); }, { sub: true }));
        };
        sub('Speed', rateLabel(media.playbackRate), 'rate');
        if (qualities.length > 1) sub('Quality', qualityLabel(), 'quality');
        if (subtitles.length && !audioMode()) sub('Subtitles', subtitleLabel(), 'subtitles');
        sub('Sleep', sleepLabel(), 'sleep');
        if (item.chapters.length) sub('Chapters', null, 'chapters');
        $.menu.append(menuItem('Keyboard shortcuts', '?', function () { help(true); }));
      } else {
        var titles = {
          rate: 'Speed', quality: 'Quality', sleep: 'Sleep', chapters: 'Chapters',
          subtitles: 'Subtitles'
        };
        var head = menuItem('\u2039 ' + titles[view], null, function () { openView('root'); });
        head.classList.add('filo-menu-back');
        $.menu.append(head);
        var picks = [];
        if (view === 'rate') picks = o.rates.map(function (r) {
          var pick = function () { rate(r, 'user'); closeMenu(); };
          return [rateLabel(r), r === media.playbackRate, pick];
        });
        if (view === 'quality') picks = qualities.map(function (q) {
          var current = quality == null ? String(qualities[0].value) : quality;
          return [q.label, String(q.value) === current, function () {
            quality = String(q.value);
            if (quality === 'auto') rememberPreferences({ qualityCap: null });
            else if (typeof q.height === 'number' && isFinite(q.height) && q.height > 0) {
              rememberPreferences({ qualityCap: q.height });
            }
            emit('filo:quality', { value: q.value });
            closeMenu();
          }];
        });
        var offAndSubtitles = [{ id: null, label: 'Off' }].concat(subtitles);
        if (view === 'subtitles') picks = offAndSubtitles.map(function (s) {
          return [s.label, s.id === subtitleId, function () {
            if (setSubtitle(s.id)) {
              rememberPreferences(s.id === null
                ? { captionsEnabled: false }
                : { captionsEnabled: true, captionLanguage: s.language });
              emit('filo:subtitle', { itemId: subtitleItemId, id: s.id, source: 'user' });
            }
            closeMenu();
          }, s.language || null];
        });
        var sleeps = SLEEP.filter(function (s) {
          return s[0] !== 'chapter' || item.chapters.length;
        });
        if (view === 'sleep') picks = sleeps.map(function (s) {
          return [s[1], s[0] === sleepMode, function () { setSleep(s[0]); closeMenu(); }];
        });
        if (view === 'chapters') {
          var cur = chapterAt(media.currentTime || 0);
          picks = item.chapters.map(function (c, i) {
            var jump = function () { seekTo(c.start); closeMenu(); };
            return [c.title || ('Chapter ' + (i + 1)), i === cur, jump, clock(c.start)];
          });
        }
        picks.forEach(function (p) {
          var b = menuItem(p[0], p[3] == null ? null : p[3], p[2], { radio: true, checked: p[1] });
          $.menu.append(b);
        });
      }
      if (focusFirst || menuReturn) {
        var landing = view === 'root' ? '.filo-menu-item' : '[aria-checked="true"]';
        var first = $.menu.querySelector(landing)
          || $.menu.querySelector('.filo-menu-item');
        if (first) first.focus({ preventScroll: true });
      }
    }

    function openView(view) {
      renderMenu(view);
    }

    function menu(v) {
      var open = v == null ? $.menu.hidden : !!v;
      if (open) {
        help(false);
        sound(false);
        menuReturn = box.contains(document.activeElement) ? document.activeElement : null;
        $.menu.hidden = false;
        box.classList.add('filo-menu-open');
        $.more.setAttribute('aria-expanded', 'true');
        wake();
        renderMenu('root');
      } else closeMenu();
    }

    function sound(v) {
      var open = v == null ? $.soundBox.hidden : !!v;
      if (open === !$.soundBox.hidden) return;
      if (open) {
        closeMenu();
        help(false);
        $.soundBox.hidden = false;
        placeSound();
        wake();
      } else {
        var hadFocus = $.soundBox.contains(document.activeElement);
        $.soundBox.hidden = true;
        if (hadFocus) $.sound.focus({ preventScroll: true });
        armHide();
      }
      $.sound.setAttribute('aria-expanded', String(open));
    }

    function placeSound() {
      $.soundBox.classList.remove('filo-sound-left');
      var spill = $.soundBox.getBoundingClientRect().right > document.documentElement.clientWidth;
      $.soundBox.classList.toggle('filo-sound-left', spill);
    }

    function closeMenu() {
      if ($.menu.hidden) return;
      var hadFocus = $.menu.contains(document.activeElement);
      $.menu.hidden = true;
      menuView = null;
      box.classList.remove('filo-menu-open');
      $.more.setAttribute('aria-expanded', 'false');
      if (hadFocus) {
        var back = menuReturn && box.contains(menuReturn) ? menuReturn : $.track;
        back.focus({ preventScroll: true });
      }
      menuReturn = null;
      armHide();
    }

    function renderHelp() {
      $.help.textContent = '';
      var h = el('div', 'filo-help-title');
      h.textContent = 'Keys';
      var close = button('filo-help-close', 'Close', null);
      close.textContent = '\u00D7';
      close.addEventListener('click', function (e) { e.stopPropagation(); help(false); });
      var dl = el('dl', 'filo-keys');
      shortcuts(o).forEach(function (r) {
        var dt = el('dt'), dd = el('dd');
        dt.textContent = r[0];
        dd.textContent = r[1];
        dl.append(dt, dd);
      });
      $.help.append(close, h, dl);
    }

    function help(v) {
      var open = v == null ? $.help.hidden : !!v;
      if (open === !$.help.hidden) return;
      if (open) {
        closeMenu();
        sound(false);
        renderHelp();
        $.help.hidden = false;
        box.classList.add('filo-help-open');
        wake();
      } else {
        var hadFocus = $.help.contains(document.activeElement);
        $.help.hidden = true;
        box.classList.remove('filo-help-open');
        if (hadFocus) $.track.focus({ preventScroll: true });
        armHide();
      }
    }

    function dismiss() {
      if (!$.help.hidden) { help(false); return true; }
      if (menuView && menuView !== 'root') { renderMenu('root'); return true; }
      if (!$.menu.hidden) { closeMenu(); return true; }
      if (!$.soundBox.hidden) { sound(false); return true; }
      return false;
    }

    function stop() {
      clearTimeout(commitTimer);
      pending = null;
      endPreview();
      closeMenu();
      sound(false);
      help(false);
      filoPaused = true;
      media.pause();
      rest();
      emit('filo:stop', {});
    }

    function loadThumbnails(url) {
      thumbs = [];
      thumbsUrl = url || null;
      if (!url || typeof fetch !== 'function') return;
      var want = url;
      fetch(url, { credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) throw new Error(String(r.status));
        return r.text();
      }).then(function (text) {
        if (thumbsUrl !== want) return;
        thumbs = parseVtt(text, new URL(url, location.href).href);
      }).catch(function () { if (thumbsUrl === want) thumbs = []; });
    }

    function subtitleLabel() {
      var entry = subtitleEntry(subtitleId);
      if (!entry) return 'Off';
      var suffix = SUBTITLE_SUFFIX[subtitleState];
      return entry.label + (suffix ? ' (' + suffix + ')' : '');
    }

    function subtitleStatus(state) {
      if (subtitleState === state) return;
      subtitleState = state;
      $.subtitleNotice.hidden = state !== 'error';
      $.subtitleNotice.textContent = state === 'error'
        ? 'Subtitles unavailable. Choose Off or try the track again.' : '';
      if (menuView) renderMenu(menuView);
      emit('filo:subtitlestate', { itemId: subtitleItemId, id: subtitleId, state: state });
    }

    function subtitleError(id, reason) {
      var messages = {
        native_track_unavailable:
          'Native HLS subtitle track not registered. '
          + 'Try Original quality, then choose subtitles again.',
        native_track_conflict:
          'Another native subtitle track is active. '
          + 'Turn it off in the native player or use Original quality.',
        load_failed: 'Subtitle file failed to load. Choose Off or try the track again.',
        empty_track: 'Subtitle file loaded but contains no readable cues.'
      };
      var message = messages[reason] || 'Subtitles unavailable. Choose Off or try the track again.';
      say(message);
      subtitleStatus('error');
      $.subtitleNotice.textContent = message;
      emit('filo:subtitleerror', { itemId: subtitleItemId, id: id, reason: reason });
    }

    function restoreSubtitlePositions() {
      var positions = subtitlePositions;
      subtitlePositions = [];
      positions.forEach(function (s) {
        s.cue.line = s.line;
        s.cue.snapToLines = s.snapToLines;
        s.cue.lineAlign = s.lineAlign;
      });
    }

    function positionSubtitles() {
      var native = own.webkitDisplayingFullscreen || own.webkitPresentationMode === 'fullscreen';
      if (!active || media !== own || audioMode() || native) {
        restoreSubtitlePositions();
        return;
      }
      var picture = own.getBoundingClientRect(), chrome = $.chrome.getBoundingClientRect();
      var apart = chrome.top >= picture.bottom || chrome.bottom <= picture.top;
      if (!picture.height || !chrome.height || apart) {
        restoreSubtitlePositions();
        return;
      }
      var bottom = Math.max(picture.top, chrome.top - 8);
      var share = (bottom - picture.top) / picture.height * 100;
      var line = Math.round(Math.max(0, Math.min(100, share)) * 100) / 100;
      var tracks = subtitleTracks.map(function (t) { return t.node.track; })
        .concat(subtitleNative.map(function (t) { return t.track; }));
      var cues = [];
      tracks.forEach(function (track) {
        if (track.mode === 'showing' && track.activeCues) {
          cues = cues.concat(Array.prototype.slice.call(track.activeCues));
        }
      });
      subtitlePositions = subtitlePositions.filter(function (s) {
        if (cues.indexOf(s.cue) >= 0) return true;
        s.cue.line = s.line;
        s.cue.snapToLines = s.snapToLines;
        s.cue.lineAlign = s.lineAlign;
        return false;
      });
      cues.forEach(function (cue) {
        var saved = subtitlePositions.some(function (s) { return s.cue === cue; });
        if (!saved) {
          if (cue.line !== 'auto' || cue.vertical || cue.region) return;
          subtitlePositions.push({
            cue: cue, line: cue.line, snapToLines: cue.snapToLines, lineAlign: cue.lineAlign
          });
        }
        if (cue.snapToLines) cue.snapToLines = false;
        if (cue.lineAlign !== 'end') cue.lineAlign = 'end';
        if (cue.line !== line) cue.line = line;
      });
    }

    function cancelSubtitleFallback() {
      clearTimeout(subtitleFallbackTimer);
      subtitleFallbackTimer = null;
    }

    function removeSubtitleTracks() {
      if (!subtitleTracks.length) return;
      restoreSubtitlePositions();
      var tracks = subtitleTracks;
      subtitleTracks = [];
      tracks.forEach(function (t) {
        t.node.removeEventListener('load', t.load);
        t.node.removeEventListener('error', t.error);
        t.node.track.removeEventListener('cuechange', positionSubtitles);
        t.node.track.mode = 'disabled';
        t.node.remove();
      });
    }

    function clearSubtitleTracks() {
      cancelSubtitleFallback();
      restoreSubtitlePositions();
      removeSubtitleTracks();
      subtitleNative.forEach(function (t) { t.track.mode = 'disabled'; });
    }

    function subtitleEntry(id) {
      return subtitles.filter(function (s) { return s.id === id; })[0];
    }

    function nativeSubtitleTracks() {
      return Array.prototype.filter.call(own.textTracks || [], function (t) {
        var ours = subtitleTracks.some(function (s) { return s.node.track === t; });
        return (t.kind === 'subtitles' || t.kind === 'captions') && !ours;
      });
    }

    function subtitleLanguage(value) {
      return String(value || '').toLowerCase().replace(/_/g, '-');
    }
    function subtitleName(value) { return String(value || '').trim().toLowerCase(); }

    function nativeSubtitle(entry) {
      if (!entry || !entry.hls) return null;
      var tracks = nativeSubtitleTracks();
      var language = subtitleLanguage(entry.language), name = subtitleName(entry.hls.name);
      var base = language.split('-')[0];
      var sameLanguage = function (s) {
        return subtitleLanguage(s.language).split('-')[0] === base;
      };
      var exact = tracks.filter(function (t) {
        return subtitleLanguage(t.language) === language && subtitleName(t.label) === name;
      });
      if (exact.length) return exact.length === 1 ? exact[0] : null;
      var named = tracks.filter(function (t) {
        return subtitleName(t.label) === name && (!t.language || sameLanguage(t));
      });
      var namedOffers = subtitles.filter(function (s) {
        return s.hls && subtitleName(s.hls.name) === name;
      });
      if (named.length === 1 && namedOffers.length === 1) return named[0];
      var languageTracks = tracks.filter(sameLanguage);
      var languageOffers = subtitles.filter(function (s) { return s.hls && sameLanguage(s); });
      return languageTracks.length === 1 && languageOffers.length === 1 ? languageTracks[0] : null;
    }

    function unknownNativeSubtitlesShowing() {
      return nativeSubtitleTracks().some(function (track) {
        var offered = subtitles.some(function (entry) { return nativeSubtitle(entry) === track; });
        return track.mode === 'showing' && !offered;
      });
    }

    function addSubtitleTrack(entry) {
      var existing = subtitleTracks.filter(function (t) {
        return t.id === entry.id && t.src === entry.src;
      })[0];
      if (existing) return existing;
      var track = el('track', '',
        { kind: 'subtitles', srclang: entry.language, label: entry.label });
      var record = { id: entry.id, src: entry.src, node: track };
      var current = function () {
        return subtitleTracks.indexOf(record) >= 0 && subtitleId === entry.id;
      };
      record.load = function () { if (current()) applySubtitles(); };
      record.error = function () { if (current()) subtitleError(entry.id, 'load_failed'); };
      track.addEventListener('load', record.load);
      track.addEventListener('error', record.error);
      track.track.addEventListener('cuechange', positionSubtitles);
      track.track.mode = 'disabled';
      subtitleTracks.push(record);
      own.appendChild(track);
      track.src = entry.src;
      return record;
    }

    function scheduleSubtitleFallback(entry) {
      var key = JSON.stringify([entry.id, entry.src]);
      if (subtitleFallbackTimer !== null || subtitleFallbackAttempts[key]) return;
      if (subtitleReloading || own.readyState < 1) return;
      var itemId = subtitleItemId;
      subtitleFallbackTimer = setTimeout(function () {
        subtitleFallbackTimer = null;
        var current = subtitleEntry(subtitleId);
        if (subtitleMode !== 'native' || subtitleReloading || media !== own) return;
        if (itemId !== subtitleItemId || !current) return;
        if (current.id !== entry.id || current.src !== entry.src) return;
        if (nativeSubtitle(current) || unknownNativeSubtitlesShowing()) {
          applySubtitles();
          return;
        }
        subtitleFallbackAttempts[key] = true;
        addSubtitleTrack(current);
        applySubtitles();
      }, 1000);
    }

    function applySubtitles() {
      if (applyingSubtitles) return;
      applyingSubtitles = true;
      try {
        var suppressed = media !== own || audioMode();
        var chosen = subtitleEntry(subtitleId), active = null, sidecar = null;
        if (subtitleMode === 'native') {
          subtitles.forEach(function (entry) {
            var track = nativeSubtitle(entry);
            if (!track) return;
            if (!subtitleNative.some(function (t) { return t.track === track; })) {
              subtitleNative.push({ track: track, mode: track.mode });
              on(track, 'cuechange', applySubtitles);
            }
            if (entry === chosen) active = track;
          });
          if (unknownNativeSubtitlesShowing()) {
            cancelSubtitleFallback();
            restoreSubtitlePositions();
            subtitleNative.forEach(function (t) {
              if (t.track.mode !== 'disabled') t.track.mode = 'disabled';
            });
            subtitleTracks.forEach(function (t) {
              if (t.node.track.mode !== 'disabled') t.node.track.mode = 'disabled';
            });
            subtitleError(subtitleId, 'native_track_conflict');
            return;
          }
          if (active) { cancelSubtitleFallback(); removeSubtitleTracks(); }
          else if (chosen && !suppressed) scheduleSubtitleFallback(chosen);
        }
        if (!chosen || suppressed) cancelSubtitleFallback();
        subtitleNative.forEach(function (t) {
          var mode = !suppressed && t.track === active ? 'showing' : 'disabled';
          if (t.track.mode !== mode) t.track.mode = mode;
        });
        subtitleTracks.forEach(function (t) {
          var selected = !suppressed && t.id === subtitleId
            && (subtitleMode === 'sidecar' || !active);
          var mode = selected ? 'showing' : 'disabled';
          if (t.node.track.mode !== mode) t.node.track.mode = mode;
          if (selected) { active = t.node.track; sidecar = t.node; }
        });
        if (!chosen) subtitleStatus('off');
        else if (suppressed) subtitleStatus('suppressed');
        else if (!active) subtitleStatus('loading');
        else if (sidecar) {
          if (sidecar.readyState === 3) subtitleError(subtitleId, 'load_failed');
          else if (sidecar.readyState === 2
            && (!sidecar.track.cues || !sidecar.track.cues.length)) {
            subtitleError(subtitleId, 'empty_track');
          }
          else subtitleStatus(sidecar.readyState === 2 ? 'ready' : 'loading');
        } else subtitleStatus(active.cues && active.cues.length ? 'ready' : 'loading');
        positionSubtitles();
      } finally { applyingSubtitles = false; }
    }

    function buildSubtitleTracks() {
      clearSubtitleTracks();
      if (subtitleMode === 'sidecar') subtitles.forEach(addSubtitleTrack);
      applySubtitles();
    }

    function setSubtitle(id) {
      if (id !== null && !subtitleEntry(id)) return false;
      if (id !== subtitleId) cancelSubtitleFallback();
      var retry = id !== null && id === subtitleId && subtitleState === 'error'
        && subtitleMode === 'sidecar';
      subtitleId = id;
      if (retry) buildSubtitleTracks();
      else applySubtitles();
      if (menuView) renderMenu(menuView);
      return true;
    }

    function setSubtitleMode(mode) {
      if (mode !== 'native' && mode !== 'sidecar') return false;
      if (subtitleMode !== mode) {
        subtitleMode = mode;
        subtitleFallbackAttempts = Object.create(null);
        buildSubtitleTracks();
      }
      return true;
    }

    function updateSubtitles(next) {
      var nextId = next.itemId == null ? null : String(next.itemId);
      var changed = nextId === null || nextId !== subtitleItemId;
      if (changed) { subtitleId = null; subtitleFallbackAttempts = Object.create(null); }
      subtitleItemId = nextId;
      if ('subtitles' in next || changed) {
        var seen = Object.create(null);
        subtitles = (Array.isArray(next.subtitles) ? next.subtitles : []).filter(function (s) {
          if (!s || typeof s.id !== 'string' || !s.id || seen[s.id]) return false;
          var named = typeof s.language === 'string' && s.language
            && typeof s.label === 'string' && s.label;
          if (typeof s.src !== 'string' || !named) return false;
          try {
            var url = new URL(s.src, location.href);
            var foreign = url.origin !== location.origin || !/^https?:$/.test(url.protocol);
            if (foreign || url.username || url.password) return false;
          } catch (_) { return false; }
          seen[s.id] = true;
          return true;
        }).map(function (s) {
          var hls = s.hls && typeof s.hls.name === 'string'
            ? { name: s.hls.name, groupId: s.hls.groupId } : null;
          return { id: s.id, language: s.language, label: s.label, src: s.src, hls: hls };
        });
      }
      if (!subtitleEntry(subtitleId)) subtitleId = null;
      if (changed && preferencesRestored && opts.preferences !== false) {
        subtitleId = preferredCaption(subtitles);
      }
      if ('subtitleMode' in next) {
        subtitleMode = next.subtitleMode === 'native' ? 'native' : 'sidecar';
      }
      buildSubtitleTracks();
    }

    function restorePreferences() {
      if (opts.preferences === false) return null;
      preferencesRestored = true;
      var prefs = readPreferences();
      own.volume = prefs.volume;
      own.muted = prefs.muted;
      media.volume = prefs.volume;
      media.muted = prefs.muted;
      rate(prefs.rate, 'restore');
      setSubtitle(preferredCaption(subtitles));
      var resolution = qualityPreference(qualities);
      var result = { preferences: prefs, quality: resolution.value, qualityResolution: resolution };
      emit('filo:preferences', {
        source: 'restore', preferences: prefs, quality: result.quality,
        qualityResolution: resolution
      });
      return result;
    }

    function setItem(next) {
      next = next || {};
      item.title = next.title || '';
      item.chapters = next.chapters || [];
      item.duration = next.duration || 0;
      if (next.kind) item.kind = next.kind;
      if ('thumbnails' in next) loadThumbnails(next.thumbnails);
      if ('waveform' in next) setWave(next.waveform);
      if ('qualities' in next) {
        qualities = next.qualities || [];
        quality = next.quality == null ? null : String(next.quality);
      }
      if ('background' in next) background = next.background || null;
      if ('artwork' in next) artwork = next.artwork || null;
      updateSubtitles(next);
      item.kicker = next.kicker || '';
      $.kicker.textContent = item.kicker;
      $.title.textContent = item.title;
      paintArt();
      paintChips();
      chapterIndex = -2;
      lastDuration = -1;
      lastSecond = -1;
      paintKind();
      paintSkin();
      paint();
      sessionMeta();
      sessionActions();
      sessionPosition();
      if (menuView) renderMenu(menuView);
    }

    function setQualities(list, current) {
      qualities = list || [];
      quality = current == null ? null : String(current);
      if (menuView) renderMenu(menuView);
    }

    var api = {
      toggle: toggle,
      skip: skip,
      seekTo: seekTo,
      seekFraction: seekFraction,
      chapter: chapter,
      showBar: showBar,
      controls: controls,
      key: remoteKey,
      back: back,
      stop: stop,
      setItem: setItem,
      setQualities: setQualities,
      setSubtitle: setSubtitle,
      setSubtitleMode: setSubtitleMode,
      restorePreferences: restorePreferences,
      rememberPreferences: rememberPreferences,
      get subtitle() { return subtitleId; },
      get subtitleState() { return subtitleState; },
      get subtitleMode() { return subtitleMode; },
      get subtitleTransport() {
        var sidecarShowing = subtitleTracks.some(function (t) {
          return t.id === subtitleId && t.node.track.mode === 'showing';
        });
        if (sidecarShowing) return 'sidecar';
        var track = nativeSubtitle(subtitleEntry(subtitleId));
        return track && track.mode === 'showing' ? 'native' : null;
      },
      get itemId() { return subtitleItemId; },
      get subtitles() {
        return subtitles.map(function (s) {
          return { id: s.id, language: s.language, label: s.label };
        });
      },
      rate: rate,
      mute: mute,
      fullscreen: fullscreen,
      dock: dock,
      pip: pip,
      globalKeys: function (v) { o.globalKeys = !!v; },
      menu: menu,
      help: help,
      focus: function () { $.track.focus({ preventScroll: true }); },
      get shown() { return active; },
      get docked() { return docked; },
      get open() { return !$.menu.hidden || !$.help.hidden; },
      get pending() { return pending; },
      get root() { return box; },
      get media() { return media; },
      get background() { return media !== own; },
      unlock: unlock,
      detach: function () {
        clearSubtitleTracks();
        subtitleNative.forEach(function (t) { t.track.mode = t.mode; });
        subtitleNative = [];
        if (media !== own) { media = own; audio.pause(); }
        sessionActions(true);
        if (session) session.metadata = null;
        if (audio) { audio.removeAttribute('src'); audio.remove(); }
        clearTimeout(commitTimer);
        clearTimeout(hideTimer);
        clearTimeout(sleepTimer);
        restoreDock();
        if (waveObserver) waveObserver.disconnect();
        listeners.forEach(function (l) { l[0].removeEventListener(l[1], l[2], l[3]); });
        listeners = [];
        built.forEach(function (n) { n.remove(); });
        box.classList.remove('filo', 'filo-audio', 'filo-video', 'filo-active', 'filo-paused',
          'filo-previewing', 'filo-held', 'filo-dragging', 'filo-menu-open', 'filo-help-open',
          'filo-tv-focus', 'filo-fullscreen', 'filo-muted', 'filo-framed', 'filo-fill',
          'filo-barskin', 'filo-barred', 'filo-waved', 'filo-theater');
        if (hadControls) own.setAttribute('controls', '');
        if (created) {
          var anchor = home.next && home.next.parentNode === home.parent ? home.next : box;
          if (home.parent) home.parent.insertBefore(own, anchor);
          box.remove();
        }
        delete own.filo;
      }
    };

    function onKey(e) {
      if (e.defaultPrevented) return;
      var path = e.composedPath ? e.composedPath() : [e.target];
      var inside = path.indexOf(box) >= 0;
      if (inside) e.filoOwned = true;
      if (typing(path)) return;
      if (e.key === 'Escape' && !inside && !$.soundBox.hidden) {
        sound(false);
        e.preventDefault();
        return;
      }
      if (!(o.globalKeys && !docked) && !inside) return;
      if (e.key === 'Escape') {
        if (dismiss()) e.preventDefault();
        return;
      }
      if (!$.help.hidden && (o.tvKeys || e.filoRemote) && /^(Arrow|Enter)/.test(e.key)) {
        if (e.key === 'Enter') help(false);
        else $.help.querySelector('button').focus({ preventScroll: true });
        e.preventDefault();
        return;
      }
      if (!$.menu.hidden && (inside && path.indexOf($.menu) >= 0 || e.filoRemote || o.tvKeys)) {
        if (e.key === 'Enter' && (e.filoRemote || o.tvKeys)) {
          var picked = $.menu.contains(document.activeElement)
            ? document.activeElement
            : $.menu.querySelector('.filo-menu-item');
          if (picked) { picked.click(); e.preventDefault(); }
        } else if (menuKey(e)) e.preventDefault();
        return;
      }
      if ((o.tvKeys || e.filoRemote) && tvKey(e)) { e.preventDefault(); return; }
      if (path[0] === $.level && /^(Arrow|Home|End|Page)/.test(e.key)) return;
      var a = keyAction(e, o);
      if (!a) return;
      if (a[0] === 'toggle' && (e.key === ' ' || e.key === 'Enter')) {
        for (var i = 0; i < path.length && path[i] !== box; i++) {
          var n = path[i];
          if (n.tagName === 'BUTTON' || n.tagName === 'A') return;
        }
      }
      e.preventDefault();
      if (a[0] !== 'showBar') wake();
      if (a[0] === 'stepRate') stepRate(a[1]);
      else if (a[0] === 'mute') mute('user');
      else api[a[0]](a[1]);
    }

    function tvKey(e) {
      if (!/^(ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Enter)$/.test(e.key)) return false;
      tvFocus = true;
      box.classList.add('filo-tv-focus');
      document.documentElement.classList.remove('zanni-pointing');
      var focused = document.activeElement;
      var buttons = Array.prototype.filter.call($.row.querySelectorAll('button'), function (b) {
        if (b.disabled || !b.getClientRects().length) return false;
        return getComputedStyle(b).visibility !== 'hidden';
      });
      var index = buttons.indexOf(focused);
      var seeking = focused === $.track;
      if (!active && !audioMode() && !barred() && !docked) {
        wake();
        $.track.focus({ preventScroll: true });
        if (e.key === 'Enter') toggle();
        return true;
      }
      wake();
      if (e.key === 'ArrowUp') {
        $.track.focus({ preventScroll: true });
        return true;
      }
      if (e.key === 'ArrowDown') {
        if (seeking || index < 0) { if (buttons[0]) buttons[0].focus({ preventScroll: true }); }
        else controls(false);
        return true;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (index >= 0) {
          var next = index + (e.key === 'ArrowLeft' ? -1 : 1);
          var landing = buttons[Math.max(0, Math.min(buttons.length - 1, next))] || $.track;
          landing.focus({ preventScroll: true });
        } else {
          $.track.focus({ preventScroll: true });
          skip(e.key === 'ArrowLeft' ? -o.step : o.step);
        }
        return true;
      }
      if (index >= 0) focused.click();
      else { $.track.focus({ preventScroll: true }); toggle(); }
      return true;
    }

    function menuKey(e) {
      var items = Array.prototype.slice.call($.menu.querySelectorAll('.filo-menu-item'));
      var i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { (items[i + 1] || items[0]).focus(); return true; }
      if (e.key === 'ArrowUp') { (items[i - 1] || items[items.length - 1]).focus(); return true; }
      if (e.key === 'ArrowLeft') {
        if (menuView !== 'root') renderMenu('root');
        else closeMenu();
        return true;
      }
      var lit = document.activeElement;
      var onSub = lit && lit.classList.contains('filo-menu-sub');
      if (e.key === 'ArrowRight' && onSub) {
        document.activeElement.click();
        return true;
      }
      return false;
    }

    function timeAtX(x) {
      var r = $.rail.getBoundingClientRect();
      var f = r.width ? Math.max(0, Math.min(1, (x - r.left) / r.width)) : 0;
      return f * duration();
    }

    function interactive(target) {
      for (var n = target; n && n !== box; n = n.parentNode) {
        if (n === $.chrome || n === $.center || n === $.menu || n === $.help) return true;
      }
      return false;
    }

    on(box, 'keydown', onKey, true);
    on(document, 'keydown', onKey);
    on($.play, 'click', toggle);
    on($.bigPlay, 'click', function (e) { e.stopPropagation(); toggle(); });
    on($.back, 'click', function () { skip(-o.step); });
    on($.backBig, 'click', function () { skip(-o.big); });
    on($.fwdBig, 'click', function () { skip(o.big); });
    on($.fwd, 'click', function () { skip(o.step); });
    on($.bigBack, 'click', function (e) { e.stopPropagation(); skip(-o.step); });
    on($.bigFwd, 'click', function (e) { e.stopPropagation(); skip(o.step); });
    on($.sound, 'click', function (e) { e.stopPropagation(); sound(); });
    on($.mute, 'click', function () { mute('user'); });
    on($.level, 'input', function () {
      var v = Number($.level.value);
      media.volume = v;
      media.muted = v === 0;
      rememberPreferences({ volume: media.volume, muted: media.muted });
    });
    on($.more, 'click', function (e) { e.stopPropagation(); menu(); });
    on($.full, 'click', function () { fullscreen(); });
    on($.pip, 'click', function () { pip(); });
    on($.expand, 'click', function (e) { e.stopPropagation(); emit('filo:expand', {}); });
    on($.close, 'click', function (e) { e.stopPropagation(); stop(); });
    on($.collapse, 'click', function (e) { e.stopPropagation(); dock(true); });
    on($.speed, 'click', function (e) { e.stopPropagation(); menu(true); openView('rate'); });
    on($.sleep, 'click', function (e) { e.stopPropagation(); menu(true); openView('sleep'); });
    on(media, 'enterpictureinpicture', function () { emit('filo:pip', { on: true }); });
    on(media, 'leavepictureinpicture', function () { emit('filo:pip', { on: false }); });
    on(own, 'webkitpresentationmodechanged', function () {
      emit('filo:pip', { on: own.webkitPresentationMode === 'picture-in-picture' });
    });
    on($.track, 'pointerdown', function (e) {
      if (e.button !== 0 || !duration()) return;
      dragging = true;
      box.classList.add('filo-held', 'filo-dragging');
      if ($.track.setPointerCapture) $.track.setPointerCapture(e.pointerId);
      wake();
      preview(timeAtX(e.clientX), null, true);
    });
    on($.track, 'pointermove', function (e) {
      if (dragging) return preview(timeAtX(e.clientX), null, true);
      if (e.pointerType === 'mouse' && duration()) preview(timeAtX(e.clientX));
    });
    on($.track, 'pointerup', function (e) {
      if (!dragging) return;
      dragging = false;
      box.classList.remove('filo-dragging');
      commit(timeAtX(e.clientX));
    });
    on($.track, 'pointercancel', function () {
      dragging = false;
      box.classList.remove('filo-dragging');
      endPreview();
      placeFill(frac(media.currentTime || 0));
    });
    on($.track, 'pointerleave', function () {
      if (!dragging && pending == null) endPreview();
    });
    on(box, 'pointerdown', function (e) {
      tvFocus = false;
      box.classList.remove('filo-tv-focus');
      lastPointer = e.pointerType || 'mouse';
      swallow = false;
      if (!$.menu.hidden && !$.menu.contains(e.target) && !$.more.contains(e.target)) {
        closeMenu();
        swallow = !interactive(e.target);
      }
      if (!$.soundBox.hidden && !$.volume.contains(e.target)) {
        sound(false);
        swallow = !interactive(e.target);
      }
    });
    on(box, 'pointermove', function (e) {
      if (e.pointerType === 'mouse') wake();
    });
    on(box, 'pointerleave', function (e) {
      if (e.pointerType === 'mouse' && !media.paused && !holding() && autohide()) rest();
    });
    on(box, 'focusout', function (e) {
      if (e.relatedTarget && box.contains(e.relatedTarget)) return;
      if (!media.paused && !holding() && autohide()) rest();
    });
    on(box, 'click', function (e) {
      if (docked) {
        if (e.target === own) emit('filo:expand', {});
        return;
      }
      if (barred()) {
        if (e.target === own) toggle();
        return;
      }
      if (interactive(e.target) || audioMode()) return;
      if (swallow) { swallow = false; return; }
      if (!$.help.hidden) { help(false); return; }
      if (lastPointer === 'mouse') { toggle(); wake(); return; }
      if (active && !media.paused) rest();
      else wake();
    });
    on(box, 'dblclick', function (e) {
      if (docked || interactive(e.target) || audioMode() || lastPointer !== 'mouse') return;
      fullscreen();
    });
    on(document, 'pointerdown', function (e) {
      if (!$.menu.hidden && !box.contains(e.target)) closeMenu();
      if (!$.soundBox.hidden && !box.contains(e.target)) sound(false);
    });
    on(document, 'fullscreenchange', function () {
      paintFull();
      positionSubtitles();
      emit('filo:fullscreen', { on: fullscreenElement() === box });
    });
    on(document, 'webkitfullscreenchange', paintFull);
    function follow(m) {
      var mine = function (fn) { return function (e) { if (e.target === media) fn(e); }; };
      on(m, 'timeupdate', mine(paint));
      on(m, 'durationchange', mine(function () {
        lastDuration = -1;
        paint();
        paintBuffered();
        sessionPosition();
      }));
      on(m, 'loadedmetadata', mine(function () { lastDuration = -1; paint(); sessionPosition(); }));
      on(m, 'progress', mine(paintBuffered));
      on(m, 'seeked', mine(function () { paintBuffered(); sessionPosition(); }));
      on(m, 'play', mine(function () { filoPaused = false; paintPlay(); }));
      on(m, 'pause', mine(paintPlay));
      on(m, 'volumechange', mine(paintVolume));
      on(m, 'ratechange', mine(function () {
        sessionPosition();
        paintChips();
        if (menuView) renderMenu(menuView);
      }));
    }
    follow(own);
    on(own, 'loadstart', function () { subtitleReloading = true; cancelSubtitleFallback(); });
    on(own, 'loadedmetadata', function () { subtitleReloading = false; applySubtitles(); });
    if (own.textTracks) {
      on(own.textTracks, 'addtrack', applySubtitles);
      on(own.textTracks, 'change', function () {
        if (applyingSubtitles || subtitleReloading || media !== own || audioMode()) return;
        if (subtitleMode === 'native' && unknownNativeSubtitlesShowing()) {
          applySubtitles();
          return;
        }
        var nativeShowing = subtitleMode !== 'native' ? [] : subtitles.filter(function (s) {
          var t = nativeSubtitle(s);
          return t && t.mode === 'showing';
        });
        var showing = nativeShowing.length ? nativeShowing : subtitles.filter(function (s) {
          return subtitleTracks.some(function (t) {
            return t.id === s.id && t.node.track.mode === 'showing';
          });
        });
        var unsure = !showing.length && subtitleId !== null && subtitleState !== 'ready';
        if (showing.length > 1 || unsure) return;
        var id = showing.length ? showing[0].id : null;
        if (id !== subtitleId) {
          setSubtitle(id);
          var selected = subtitleEntry(id);
          rememberPreferences(selected
            ? { captionsEnabled: true, captionLanguage: selected.language }
            : { captionsEnabled: false });
          emit('filo:subtitle', { itemId: subtitleItemId, id: id, source: 'user' });
        } else applySubtitles();
      });
    }
    on(own, 'pause', function () { ownPausedAt = Date.now(); });
    on(document, 'click', unlock, true);
    on(document, 'touchend', unlock, true);
    on(document, 'keydown', unlock, true);
    on(document, 'visibilitychange', function () {
      if (hidden()) toBackground();
      else toForeground();
    });
    on(window, 'pagehide', toBackground);
    on(window, 'pageshow', function () { if (!hidden()) toForeground(); });

    if (opts.rate) rate(opts.rate);
    box.classList.add('filo-active');
    setItem({
      itemId: opts.itemId, subtitles: opts.subtitles, title: item.title, chapters: item.chapters,
      duration: item.duration, kind: item.kind, thumbnails: opts.thumbnails, kicker: opts.kicker
    });
    paintBuffered();
    paintPlay();
    paintVolume();
    paintFull();
    paintSkin();
    if (typeof ResizeObserver === 'function') {
      waveObserver = new ResizeObserver(function () { drawWave(); });
      waveObserver.observe($.rail);
    }
    on(window, 'resize', positionSubtitles);
    on(own, 'webkitpresentationmodechanged', positionSubtitles);
    on(own, 'webkitbeginfullscreen', positionSubtitles);
    on(own, 'webkitendfullscreen', positionSubtitles);
    if (opts.waveform) setWave(opts.waveform);
    if (opts.docked) dock(true);
    own.filo = api;
    return api;
  }

  function fromData(n) {
    var a = n.getAttribute('data-filo-autohide');
    return {
      globalKeys: n.getAttribute('data-filo-keys') === 'global',
      title: n.getAttribute('data-filo-title') || n.getAttribute('title') || '',
      thumbnails: n.getAttribute('data-filo-thumbnails') || undefined,
      autohide: a == null ? undefined : Number(a),
      boil: n.getAttribute('data-filo-boil') !== 'off'
    };
  }

  function boot() {
    var nodes = document.querySelectorAll('video[data-filo], audio[data-filo]');
    for (var i = 0; i < nodes.length; i++) if (!nodes[i].filo) attach(nodes[i], fromData(nodes[i]));
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    attach: attach, clock: clock, parseVtt: parseVtt, shortcuts: shortcuts,
    preferences: {
      read: readPreferences, write: writePreferences, quality: preferredQuality,
      qualityResolution: qualityPreference, caption: preferredCaption
    }
  };
}));
