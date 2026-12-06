'use strict';

(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.zanni = root.zanni || {};
    root.zanni.scriba = api;
  }
}(typeof self !== 'undefined' ? self : this, function () {

  var SAFE_SCHEMES = { 'http:': 1, 'https:': 1, 'mailto:': 1 };

  function escapeHTML(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function escapeAttr(s) {
    return escapeHTML(s).replace(/"/g, '&quot;');
  }

  function safeURL(raw) {
    var url = raw.replace(/&amp;/g, '&').trim();
    if (/^[#/]/.test(url)) return url;
    var m = /^([a-zA-Z][a-zA-Z0-9+.-]*:)/.exec(url);
    if (!m) return 'https://' + url;
    return SAFE_SCHEMES[m[1].toLowerCase()] ? url : null;
  }

  function toHTML(src) {
    if (src == null) return '';
    var stash = [];
    function keep(html) { return '\u0000' + (stash.push(html) - 1) + '\u0000'; }
    function keepBlock(html) { return '\u0001' + (stash.push(html) - 1) + '\u0001'; }

    var s = String(src).replace(/\r\n/g, '\n');

    s = s.replace(/```[ \t]*([A-Za-z0-9_+-]*)[ \t]*\n([\s\S]*?)```/g, function (_, lang, body) {
      var open = lang ? '<pre><code class="language-' + escapeAttr(lang) + '">' : '<pre><code>';
      return keepBlock(open + escapeHTML(body.replace(/\n+$/, '')) + '</code></pre>');
    });
    s = s.replace(/`([^`\n]+)`/g, function (_, code) {
      return keep('<code>' + escapeHTML(code) + '</code>');
    });

    s = escapeHTML(s);

    s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, function (whole, text, href) {
      var url = safeURL(href);
      return url === null ? text : keep(anchor(url, text));
    });
    s = s.replace(/(^|[\s(])((?:https?:\/\/|www\.)[^\s<>()]+[^\s<>().,;:!?])/g,
      function (_, lead, url) {
        var safe = safeURL(url);
        return safe === null ? lead + url : lead + keep(anchor(safe, url));
      });

    s = s.replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g, function (_, a, b) {
      return '<b>' + (a || b) + '</b>';
    });
    s = s.replace(/(^|[\s(])[*_](\S|\S[^*_\n]*\S)[*_]($|[\s).,!?;:])/g, '$1<i>$2</i>$3');
    s = s.replace(/~~([^~\n]+)~~/g, '<s>$1</s>');

    s = blocks(s);

    return s.replace(/[\u0000\u0001](\d+)[\u0000\u0001]/g, function (_, i) {
      var v = stash[Number(i)];
      return v === undefined ? '' : v;
    }).trim();
  }

  function anchor(url, text) {
    return '<a href="' + escapeAttr(url) + '" target="_blank" rel="noopener noreferrer">'
      + text + '</a>';
  }

  function blocks(s) {
    var out = [];
    var chunks = s.split(/\n{2,}/);
    for (var c = 0; c < chunks.length; c++) {
      var lines = chunks[c].replace(/^\n+|\n+$/g, '').split('\n');
      var para = [], list = null, kind = '';

      function flushPara() {
        if (para.length) { out.push('<p>' + para.join('<br>') + '</p>'); para = []; }
      }
      function flushList() {
        if (list) { out.push('<' + kind + '>' + list.join('') + '</' + kind + '>'); list = null; }
      }
      function flush() { flushPara(); flushList(); }

      for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        if (!line.trim()) continue;

        if (/^\u0001\d+\u0001$/.test(line.trim())) { flush(); out.push(line.trim()); continue; }

        var heading = /^(#{1,6})[ \t]+(.+)$/.exec(line);
        if (heading) {
          flush();
          var level = Math.min(heading[1].length + 2, 6);
          out.push('<h' + level + '>' + heading[2] + '</h' + level + '>');
          continue;
        }

        if (/^[ \t]*(?:[-*_][ \t]*){3,}$/.test(line)) { flush(); out.push('<hr>'); continue; }

        var bullet = /^[ \t]*[-*+][ \t]+(\S.*)$/.exec(line);
        var number = /^[ \t]*\d+[.)][ \t]+(\S.*)$/.exec(line);
        if (bullet || number) {
          var want = bullet ? 'ul' : 'ol';
          flushPara();
          if (list && kind !== want) flushList();
          if (!list) { list = []; kind = want; }
          list.push('<li>' + (bullet ? bullet[1] : number[1]) + '</li>');
          continue;
        }

        flushList();
        para.push(line);
      }
      flush();
    }
    return out.join('\n');
  }

  function render(el, src) {
    if (!el) return el;
    el.innerHTML = toHTML(src);
    el.classList.add('scriba');
    return el;
  }

  function auto(root) {
    var scope = root || document;
    var nodes = scope.querySelectorAll('[data-scriba]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.dataset.scribaDone) continue;
      render(el, el.textContent);
      el.dataset.scribaDone = '1';
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { auto(); });
    } else {
      auto();
    }
  }

  return { toHTML: toHTML, render: render, auto: auto, safeURL: safeURL };
}));
