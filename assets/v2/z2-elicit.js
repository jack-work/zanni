/* zanni2 · z2-elicit.js — z2.elicit: render questions put to a person (one "ask" each) and take their answer, keyboard
 * first. No dependencies, DOM only (no innerHTML). Styles: z2-elicit.css (.z2-el*). Markdown is the consumer's: pass
 * md(node, text, {inline}) (it must build DOM nodes and allow only http(s) links).
 *
 * An item (every field optional but ask; arrays may also arrive as JSON text):
 *   title, ask, context, severity (blocker|high|medium|low|info), since (ISO UTC), expires (ISO UTC), order (int),
 *   pr ("owner/repo#N" or a URL), links [{label, url}], snippets [{lang, code, caption, path}], blob {ref, kind, alt},
 *   options [{id, label, detail, default}], status (open|elaborate|answered|done|withdrawn), default, answer, elaborate,
 *   elaboration, resolved.
 *
 *   z2.elicit.norm(raw)                 -> a clean item (types checked, arrays parsed, unsafe links dropped)
 *   z2.elicit.SORTS                     [[key, label]]: order, since, expiry, severity, status, pr
 *   z2.elicit.compare(key)              -> (a, b) over rows {item (normed), id, deadline}; "-key" reverses; blanks last
 *   z2.elicit.card({id, md, send, prHref, fmtTime, labels})
 *        -> {node, id, update(item, ctx), tick(now), open(bool), isOpen(), focus(), reply(field), pick(n)}
 *        send(field, value, status) -> Promise: writes one reply (field answer|elaborate); the card shows progress/error
 *        ctx: {canWrite, readOnly (text when not), asker, deadline (ms|null), board (label shown when given)}
 *   z2.elicit.keys(list, {search, sort, help})   the keyboard for a list host holding cards (see KEYS)
 */
(function (root) {
  "use strict";

  var SEV = ["blocker", "high", "medium", "low", "info"];
  var STATUS = ["open", "elaborate", "answered", "done", "withdrawn"];
  var CLOSED = { done: 1, withdrawn: 1, resolved: 1, closed: 1 };
  var SAFE = /^https?:\/\/[^\s<>"]+$/i;
  var KEYS = [
    ["j / k", "next / previous question"],
    ["o or Enter", "open or close the question"],
    ["x", "open or close every question"],
    ["a", "write an answer"],
    ["e", "ask to elaborate"],
    ["1-9", "choose option n"],
    ["Ctrl+Enter", "send what you typed"],
    ["/", "search"],
    ["s", "sort"],
    ["Esc", "leave the field"],
    ["?", "this help"],
  ];

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function str(v) { return v == null ? "" : typeof v === "string" ? v : JSON.stringify(v); }
  function arr(v) {
    if (typeof v === "string" && /^\s*[\[{]/.test(v)) { try { v = JSON.parse(v); } catch (e) { return []; } }
    if (Array.isArray(v)) return v;
    if (v && typeof v === "object") return Object.keys(v).sort(function (a, b) { return Number(a) - Number(b) || (a < b ? -1 : a > b ? 1 : 0); }).map(function (k) { return v[k]; });
    return [];
  }
  function obj(v) {
    if (typeof v === "string" && /^\s*\{/.test(v)) { try { v = JSON.parse(v); } catch (e) { return null; } }
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  }
  function firstLine(s) { var t = str(s).replace(/[`*_>#\[\]]/g, "").trim().split(/\n/)[0] || ""; return t.length > 120 ? t.slice(0, 117) + "..." : t; }

  function norm(raw) {
    var r = raw && typeof raw === "object" ? raw : {};
    var sev = str(r.severity).toLowerCase();
    var it = {
      ask: str(r.ask), context: str(r.context), default: str(r["default"]), status: str(r.status).toLowerCase() || "open",
      severity: SEV.indexOf(sev) >= 0 ? sev : "", since: str(r.since), expires: str(r.expires),
      order: r.order == null || r.order === "" || isNaN(Number(r.order)) ? null : Number(r.order),
      answer: str(r.answer), elaborate: str(r.elaborate), elaboration: str(r.elaboration), resolved: str(r.resolved),
      pr: str(r.pr).trim(),
    };
    it.title = str(r.title).trim() || firstLine(it.ask);
    it.links = arr(r.links).map(function (l) {
      l = obj(l) || (typeof l === "string" ? { url: l } : {});
      return { label: str(l.label) || str(l.url), url: str(l.url), safe: SAFE.test(str(l.url)) };
    }).filter(function (l) { return l.url; });
    it.snippets = arr(r.snippets).map(function (s) {
      s = obj(s) || (typeof s === "string" ? { code: s } : {});
      return { lang: str(s.lang).replace(/[^\w+#.-]/g, "").slice(0, 24), code: str(s.code), caption: str(s.caption), path: str(s.path) };
    }).filter(function (s) { return s.code; });
    it.options = arr(r.options).map(function (o, i) {
      o = obj(o) || (typeof o === "string" ? { id: o, label: o } : {});
      var id = str(o.id).toLowerCase().replace(/[^a-z0-9-]/g, "") || String(i + 1);
      return { id: id, label: str(o.label) || id, detail: str(o.detail), "default": o["default"] === true || o["default"] === "true" };
    });
    var b = obj(r.blob);
    it.blob = b && str(b.ref) ? { ref: str(b.ref), kind: str(b.kind) === "html" ? "html" : "svg", alt: str(b.alt) } : null;
    return it;
  }

  // ---- sorting: rows {item, id, deadline}; blanks always last, whatever the direction ----
  var SORTS = [["order", "Order"], ["since", "Oldest first"], ["expiry", "Expires soonest"], ["severity", "Severity"], ["status", "Status"], ["pr", "PR"]];
  function prKey(pr) {
    var m = /^(.*?)(?:#|\/pull\/|\/pullrequest\/)(\d+)\/?$/.exec(pr);
    return m ? [m[1].replace(/^https?:\/\/[^/]+\//, "").toLowerCase(), Number(m[2])] : [pr.toLowerCase(), 0];
  }
  function keyOf(k, r) {
    var it = r.item;
    switch (k) {
      case "order": return it.order;
      case "since": { var t = Date.parse(it.since); return isNaN(t) ? null : t; }
      case "expiry": return r.deadline == null ? null : r.deadline;
      case "severity": return it.severity ? SEV.indexOf(it.severity) : null;
      case "status": { var i = STATUS.indexOf(it.status); return i < 0 ? STATUS.length : i; }
      case "pr": return it.pr ? prKey(it.pr) : null;
    }
    return null;
  }
  function cmpVal(a, b) {
    if (Array.isArray(a)) { for (var i = 0; i < a.length; i++) { var c = cmpVal(a[i], b[i]); if (c) return c; } return 0; }
    return a < b ? -1 : a > b ? 1 : 0;
  }
  function compare(key) {
    var dir = str(key).charAt(0) === "-" ? -1 : 1, k = str(key).replace(/^-/, "") || "order";
    return function (x, y) {
      var a = keyOf(k, x), b = keyOf(k, y);
      if (a == null || b == null) { if (a != null) return -1; if (b != null) return 1; }
      else { var c = cmpVal(a, b) * dir; if (c) return c; }
      // ties: manual order, then oldest ask, then id
      var o = cmpVal(x.item.order == null ? 1e15 : x.item.order, y.item.order == null ? 1e15 : y.item.order);
      if (o) return o;
      var s = cmpVal(Date.parse(x.item.since) || 1e15, Date.parse(y.item.since) || 1e15);
      return s || cmpVal(str(x.id), str(y.id));
    };
  }

  // ---- time ----
  function ago(ms) {
    var m = Math.round(ms / 60000);
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    var h = Math.floor(m / 60);
    if (h < 48) return h + " h " + (m % 60) + " min ago";
    return Math.floor(h / 24) + " d ago";
  }
  var DT = typeof Intl !== "undefined" ? new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", month: "short", day: "numeric" }) : null;
  function fmtDefault(d) { return DT ? DT.format(d) : d.toISOString().slice(0, 16).replace("T", " ") + "Z"; }

  function prHrefDefault(pr) {
    if (SAFE.test(pr)) return pr;
    var m = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(pr);
    return m ? "https://github.com/" + m[1] + "/" + m[2] + "/pull/" + m[3] : null;
  }

  // ---- one card ----
  var seq = 0;
  function card(opt) {
    var id = str(opt.id), md = opt.md, n = ++seq;
    var fmt = opt.fmtTime || fmtDefault, prHref = opt.prHref || prHrefDefault;
    var L = Object.assign({ answer: "Answer", elaborate: "Ask to elaborate", yours: "Your answer", asked: "You asked", resolved: "Resolved",
      none: "If no answer", choose: "Choose one (or write your own)" }, opt.labels || {});
    var node = el("article", "z2-el");
    node.dataset.id = id;
    var head = el("header", "z2-el-head");
    var tog = el("button", "z2-el-tog");
    tog.type = "button";
    tog.setAttribute("aria-expanded", "true");
    var title = el("span", "z2-el-title");
    tog.append(title);
    var chips = el("span", "z2-el-chips");
    var sev = el("span", "z2-el-chip z2-el-sev");
    var st = el("span", "z2-el-chip z2-el-st");
    var pr = el("a", "z2-el-chip z2-el-pr");
    pr.target = "_blank"; pr.rel = "noopener noreferrer";
    chips.append(sev, pr, st);
    head.append(tog, chips);
    var meta = el("p", "z2-el-meta");
    var preview = el("p", "z2-el-preview");
    var body = el("div", "z2-el-body");
    body.id = "z2-el-b" + n;
    tog.setAttribute("aria-controls", body.id);
    var ask = el("div", "z2-el-ask md");
    var context = el("div", "z2-el-context md");
    var snips = el("div", "z2-el-snips");
    var links = el("ul", "z2-el-links");
    var opts = el("fieldset", "z2-el-opts");
    var clock = el("p", "z2-el-clock");
    var def = el("div", "z2-el-default md");
    var said = el("div", "z2-el-said");
    var ro = el("p", "z2-el-ro");
    var inputs = el("div", "z2-el-inputs");
    body.append(ask, context, snips, links, opts, def, clock, said, ro, inputs);
    node.append(head, meta, preview, body);

    var chosen = null, optBtns = [], fields = {}, isOpen = true, sig = "", deadline = null, status = "open", item = null;

    function field(name, statusValue) {
      var wrap = el("div", "z2-el-field");
      var lab = el("label", "z2-el-label", L[name]);
      var ta = el("textarea", "z2-el-ta");
      ta.rows = 3;
      ta.id = "z2-el-" + name + n;
      lab.htmlFor = ta.id;
      var btn = el("button", "z2-el-send", L[name]);
      btn.type = "button";
      var msg = el("span", "z2-el-msg");
      msg.setAttribute("aria-live", "polite");
      function go() {
        var text = ta.value.trim();
        var value = text;
        if (name === "answer" && chosen) value = chosen + (text ? "\n\n" + text : "");
        if (!value) { msg.textContent = name === "answer" && optBtns.length ? "choose an option or write something" : "write something first"; return; }
        btn.disabled = true;
        msg.classList.remove("z2-el-err");
        msg.textContent = "sending";
        Promise.resolve().then(function () { return opt.send(name, value, statusValue); }).then(function () {
          ta.value = ""; if (name === "answer") choose(null);
          msg.textContent = "sent " + new Date().toISOString().slice(11, 19) + "Z";
        }, function (e) {
          msg.textContent = (e && e.message) || String(e);
          msg.classList.add("z2-el-err");
        }).then(function () { btn.disabled = false; });
      }
      btn.addEventListener("click", go);
      ta.addEventListener("keydown", function (e) { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } });
      var row = el("div", "z2-el-row");
      row.append(btn, msg);
      wrap.append(lab, ta, row);
      fields[name] = { ta: ta, btn: btn, msg: msg };
      return wrap;
    }
    inputs.append(field("answer", "answered"), field("elaborate", "elaborate"));

    function choose(oid) {
      chosen = oid;
      optBtns.forEach(function (b) { b.setAttribute("aria-checked", String(b.dataset.opt === oid)); });
    }
    function setOpen(on) {
      isOpen = !!on;
      tog.setAttribute("aria-expanded", String(isOpen));
      body.hidden = !isOpen;
      preview.hidden = isOpen || !preview.textContent;
      node.classList.toggle("z2-el-closed", !isOpen);
    }
    tog.addEventListener("click", function () { setOpen(!isOpen); });

    function said1(cls, who, text) {
      var d = el("div", cls);
      d.append(el("p", "z2-el-who", who));
      d.append(md(el("div", "md"), text));
      return d;
    }

    function update(raw, ctx) {
      ctx = ctx || {};
      item = raw && raw.links && raw.options ? raw : norm(raw);
      status = item.status;
      deadline = ctx.deadline == null ? null : ctx.deadline;
      var s = JSON.stringify([item, !!ctx.canWrite, str(ctx.readOnly), str(ctx.asker), str(ctx.board)]);
      if (s !== sig) {
        sig = s;
        node.dataset.status = status;
        node.dataset.severity = item.severity || "none";
        title.textContent = item.title || id;
        sev.textContent = item.severity;
        sev.hidden = !item.severity;
        st.textContent = status;
        var href = item.pr ? prHref(item.pr) : null;
        pr.hidden = !item.pr;
        pr.textContent = item.pr.replace(/^https?:\/\/[^/]+\//, "").replace(/\/pull\/(\d+)$/, "#$1");
        if (href) { pr.href = href; } else { pr.removeAttribute("href"); }
        preview.textContent = firstLine((item.ask !== item.title && item.ask) || item.context || (item.answer ? L.yours + ": " + item.answer : "") || (item.elaborate ? L.asked + ": " + item.elaborate : ""));
        preview.hidden = isOpen || !preview.textContent;
        md(ask, item.ask);
        ask.hidden = !item.ask || item.ask === item.title;
        md(context, item.context);
        context.hidden = !item.context;
        snips.textContent = "";
        item.snippets.forEach(function (sn) {
          var fig = el("figure", "z2-el-snip");
          if (sn.caption || sn.path || sn.lang) {
            var cap = el("figcaption", "z2-el-snipcap");
            if (sn.caption) cap.append(el("span", null, sn.caption));
            if (sn.path) cap.append(el("code", "z2-el-path", sn.path));
            if (sn.lang) cap.append(el("span", "z2-el-lang", sn.lang));
            fig.append(cap);
          }
          var pre = el("pre", "z2-el-pre");
          pre.tabIndex = 0;
          var code = el("code", sn.lang ? "language-" + sn.lang : null, sn.code);
          pre.append(code);
          fig.append(pre);
          snips.append(fig);
        });
        snips.hidden = !item.snippets.length;
        links.textContent = "";
        item.links.forEach(function (l) {
          var li = el("li");
          if (l.safe) { var a = el("a", null, l.label); a.href = l.url; a.target = "_blank"; a.rel = "noopener noreferrer"; li.append(a); }
          else li.append(el("span", null, l.label + " (" + l.url + ")"));
          links.append(li);
        });
        links.hidden = !item.links.length;
        opts.textContent = "";
        optBtns = [];
        if (item.options.length) {
          opts.append(el("legend", "z2-el-label", L.choose));
          var grp = el("div", "z2-el-optrow");
          grp.setAttribute("role", "radiogroup");
          grp.setAttribute("aria-label", L.choose);
          item.options.forEach(function (o, i) {
            var b = el("button", "z2-el-opt");
            b.type = "button";
            b.dataset.opt = o.id;
            b.setAttribute("role", "radio");
            b.setAttribute("aria-checked", "false");
            b.append(el("span", "z2-el-optn", String(i + 1)), el("span", "z2-el-optl", o.label));
            if (o["default"]) b.append(el("span", "z2-el-optd", "default"));
            if (o.detail) { var d = el("span", "z2-el-optx"); md(d, o.detail, { inline: true }); b.append(d); }
            b.addEventListener("click", function () { choose(chosen === o.id ? null : o.id); });
            grp.append(b);
            optBtns.push(b);
          });
          opts.append(grp);
          if (chosen && !item.options.some(function (o) { return o.id === chosen; })) chosen = null;
          choose(chosen);
        }
        opts.hidden = !item.options.length;
        def.textContent = "";
        if (item["default"]) def.append(md(el("div", "md"), L.none + ": " + item["default"]));
        def.hidden = !item["default"];
        said.textContent = "";
        if (item.answer) said.append(said1("z2-el-mine", L.yours, item.answer));
        if (item.elaborate) said.append(said1("z2-el-mine", L.asked, item.elaborate));
        var asker = str(ctx.asker).split(" @")[0] || "Asker";
        if (item.elaboration) said.append(said1("z2-el-theirs", asker, item.elaboration));
        if (item.resolved) said.append(said1("z2-el-theirs", L.resolved, item.resolved));
        said.hidden = !said.childNodes.length;
        var w = !!ctx.canWrite;
        inputs.hidden = !w || !!CLOSED[status];
        ro.hidden = w;
        ro.textContent = w ? "" : str(ctx.readOnly);
      }
      var since = Date.parse(item.since);
      meta.textContent = (ctx.board ? ctx.board + " · " : "") + id + " · asked " + (isNaN(since) ? "?" : fmt(new Date(since)) + ", " + ago(Date.now() - since));
      tick(Date.now());
    }

    function tick(now) {
      var show = deadline != null && status === "open";
      clock.hidden = !show;
      if (!show) return;
      var left = deadline - now;
      var late = left <= 0, soon = !late && left < 10 * 60000;
      if (late) clock.textContent = "expired " + ago(-left) + " (at " + fmt(new Date(deadline)) + ")";
      else {
        var h = Math.floor(left / 3600000), m = Math.floor((left % 3600000) / 60000), s = Math.floor((left % 60000) / 1000);
        clock.textContent = (h ? h + " h " + m + " min" : m + ":" + (s < 10 ? "0" : "") + s) + " left (until " + fmt(new Date(deadline)) + ")";
      }
      clock.className = "z2-el-clock" + (late ? " z2-el-late" : soon ? " z2-el-soon" : "");
    }

    function reply(name) {
      if (!fields[name] || inputs.hidden) return false;
      setOpen(true);
      fields[name].ta.focus();
      return true;
    }
    function pick(i) {
      var b = optBtns[i];
      if (!b || inputs.hidden) return false;
      setOpen(true);
      choose(b.dataset.opt);
      b.focus();
      return true;
    }
    var api = { node: node, id: id, update: update, tick: tick, open: setOpen, isOpen: function () { return isOpen; },
      focus: function () { tog.focus(); }, reply: reply, pick: pick, item: function () { return item; } };
    node.z2el = api;
    return api;
  }

  // ---- the keyboard for a list of cards ----
  function typing(t) { return t && (t.tagName === "TEXTAREA" || t.tagName === "SELECT" || (t.tagName === "INPUT" && !/^(button|checkbox|radio)$/.test(t.type)) || t.isContentEditable); }
  function keys(list, o) {
    o = o || {};
    var help = null;
    function cards() { return Array.prototype.slice.call(list.querySelectorAll(".z2-el")).map(function (n) { return n.z2el; }).filter(Boolean); }
    function current() {
      var a = document.activeElement;
      var n = a && a.closest ? a.closest(".z2-el") : null;
      return n && n.z2el ? n.z2el : null;
    }
    function move(d) {
      var cs = cards();
      if (!cs.length) return;
      var c = current(), i = c ? cs.indexOf(c) : -1;
      var next = cs[Math.max(0, Math.min(cs.length - 1, i < 0 ? (d > 0 ? 0 : cs.length - 1) : i + d))];
      next.focus();
      next.node.scrollIntoView({ block: "nearest" });
    }
    function toggleHelp() {
      if (help) { help.remove(); help = null; return; }
      help = el("aside", "z2-el-help");
      help.setAttribute("role", "dialog");
      help.setAttribute("aria-label", "Keyboard");
      help.append(el("p", "z2-el-who", "Keyboard"));
      var dl = el("dl");
      KEYS.forEach(function (k) { dl.append(el("dt", null, k[0]), el("dd", null, k[1])); });
      help.append(dl);
      var x = el("button", "z2-el-send", "Close");
      x.type = "button";
      x.addEventListener("click", toggleHelp);
      help.append(x);
      document.body.append(help);
      x.focus();
    }
    document.addEventListener("keydown", function (e) {
      if (e.defaultPrevented || e.altKey) return;
      if (e.key === "Escape") {
        if (help) { toggleHelp(); e.preventDefault(); return; }
        if (typing(e.target)) { var c0 = current(); if (c0) c0.focus(); else e.target.blur(); e.preventDefault(); }
        return;
      }
      if (typing(e.target) || e.ctrlKey || e.metaKey) return;
      var c = current(), k = e.key;
      if (k === "j") move(1);
      else if (k === "k") move(-1);
      else if (k === "o" && c) c.open(!c.isOpen());
      else if (k === "x") { var cs = cards(), any = cs.some(function (x) { return !x.isOpen(); }); cs.forEach(function (x) { x.open(any); }); }
      else if ((k === "a" || k === "e") && (c || cards()[0])) { if (!(c || cards()[0]).reply(k === "a" ? "answer" : "elaborate")) return; }
      else if (/^[1-9]$/.test(k) && c) { if (!c.pick(Number(k) - 1)) return; }
      else if (k === "/" && o.search) o.search.focus();
      else if (k === "s" && o.sort) o.sort.focus();
      else if (k === "?") toggleHelp();
      else return;
      e.preventDefault();
    });
    return { help: toggleHelp, keys: KEYS };
  }

  root.z2 = Object.assign(root.z2 || {}, {
    elicit: { norm: norm, SORTS: SORTS, SEVERITIES: SEV, compare: compare, card: card, keys: keys, ago: ago, _prKey: prKey },
  });
})(typeof window !== "undefined" ? window : globalThis);
