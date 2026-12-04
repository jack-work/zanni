/* zanni2 · z2-elicit.js — z2.elicit: render questions put to a person (one "ask" each) and take their answer, keyboard
 * first. No dependencies, DOM only (no innerHTML). Styles: z2-elicit.css (.z2-el*). Markdown is the consumer's: pass
 * md(node, text, {inline}) (it must build DOM nodes and allow only http(s) links).
 *
 * An item (every field optional but ask; arrays may also arrive as JSON text):
 *   title, ask, context (ask and context may be a blob below, kind md (the default) or txt), severity (blocker|high|medium|low|info), since (ISO UTC), expires (ISO UTC), order (int),
 *   pr ("owner/repo#N" or a URL), links [{label, url}], snippets [{lang, code, caption, path}],
 *   blob {"$blob": "<scheme>:<owner>/<repo>/<path>@<sha>", kind (md|txt|json|svg|html), bytes, alt}, or a list of them,
 *   options [{id, label, detail, default, recommended}], status (open|elaborate|answered|done|withdrawn), default, answer,
 *   elaborate, elaboration, resolved; v1.1: where (one plain line: what it concerns), no_default (true: never times out,
 *   no countdown), evidence [{quote, url, source}] (folded with snippets and blobs under one Evidence section), read (ISO
 *   UTC when the person marked it read; an OPEN item without it is unread).
 *
 *   z2.elicit.norm(raw)                 -> a clean item (types checked, arrays parsed, unsafe links dropped)
 *   z2.elicit.SORTS                     [[key, label]]: order, since, expiry, severity, status, pr
 *   z2.elicit.compare(key)              -> (a, b) over rows {item (normed), id, deadline}; "-key" reverses; blanks last
 *   z2.elicit.card({id, md, send, prHref, fmtTime, labels})
 *        -> {node, id, update(item, ctx), tick(now), open(bool), isOpen(), focus(), reply(field), pick(n), answerWith(n),
 *            markRead(on?), evidence(on?), unread()}
 *        send(field, value, status) -> Promise: writes one field (answer|elaborate with status answered|elaborate; read with
 *        status null); the card shows progress/error. answerWith(n) sends option n as the answer at once (keys 1-9).
 *        ctx: {canWrite, readOnly (text when not), asker, deadline (ms|null), board (label shown when given)}
 *        highlight(code, lang) -> Node | null: the snippet renderer (default z2.elicit.highlight)
 *        blobUrl(blob) -> url | null: where the consumer serves a blob ref. The card fetches it once per ref (cached by
 *        ref, so by sha) and shows md (via md), txt and json as text, svg as an <img>, html in an <iframe sandbox=""> (no
 *        script, no same origin; the server should send CSP sandbox too). A refusal shows one plain line: the code from the
 *        server's X-Blob-Error header (bad-ref, repo-undeclared, repo-gone, sha-unknown, sha-unreachable, path-missing, too-big,
 *        bytes-mismatch, fetch-failed) and its detail. null: the ref as text.
 *        diffUrl(a, b) -> url | null: two blobs with the same repo and path but different commits get a "diff" link
 *   z2.elicit.keys(list, {search, sort})   the keyboard for a list host holding cards (see KEYS); -> {help(), full()}
 *   z2.elicit.highlight(code, lang)      -> a DocumentFragment of spans (.z2-hl-k keyword, -s string, -c comment, -n number,
 *                                        -add/-del/-meta diff lines); a small lexer per language family, no dependencies
 *   Full screen: a card's own button or f (the card fills the view); F the whole list; Esc leaves.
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
    ["f", "this question full screen"],
    ["F", "the whole list full screen"],
    ["a", "write an answer"],
    ["e", "ask to elaborate"],
    ["1-9", "answer with option n (sends at once)"],
    ["r", "mark read / unread"],
    ["v", "show or hide the evidence"],
    ["Ctrl+Enter", "send what you typed"],
    ["/", "search"],
    ["s", "sort"],
    ["Esc", "leave the field or full screen"],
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
  function firstLine(s, whole) { var t = str(s).replace(/[`*_>#\[\]]/g, "").trim().split(/\n/)[0] || ""; return !whole && t.length > 120 ? t.slice(0, 117) + "..." : t; }

  // blob refs (the blob-refs design, sec 1): {"$blob": ref, kind, bytes, alt}; readers take 7-40 hex
  var REF = /^[a-z][a-z0-9-]*:([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\/((?:[A-Za-z0-9._ -]+\/)*[A-Za-z0-9._ -]+)@([0-9a-f]{7,40})$/;
  var KINDS = { md: 1, txt: 1, json: 1, svg: 1, html: 1 };
  function blobRef(b) {
    b = obj(b);
    if (!b || b["$blob"] == null) return null;
    var ref = str(b["$blob"]).trim(), m = REF.exec(ref), ok = !!m && m[3].split("/").indexOf("..") < 0;
    var by = b.bytes == null || b.bytes === "" || isNaN(Number(b.bytes)) ? null : Number(b.bytes);
    return { ref: ref, kind: KINDS[str(b.kind)] ? str(b.kind) : "txt", bytes: by, alt: str(b.alt),
             owner: ok ? m[1] : "", repo: ok ? m[2] : "", path: ok ? m[3] : "", sha: ok ? m[4] : "",
             err: ok ? "" : "bad-ref", detail: ok ? "" : "a ref is <scheme>:<owner>/<repo>/<path>@<sha>" };
  }
  // a prose blob: md unless it says txt; any other kind is refused (a picture or a page is evidence, not prose)
  function proseRef(v) {
    var o = obj(v), b = o && o["$blob"] != null ? blobRef(o) : null;
    if (!b) return null;
    b.kind = o.kind == null || o.kind === "" ? "md" : str(o.kind);
    if (!b.err && b.kind !== "md" && b.kind !== "txt") { b.err = "bad-kind"; b.detail = "a prose section is md or txt, not " + b.kind; b.kind = "txt"; }
    return b;
  }
  var blobCache = {};
  function fetchBlob(url, kind) {
    if (!blobCache[url]) blobCache[url] = fetch(url, { credentials: "same-origin" }).then(function (r) {
      if (r.ok) return (kind === "svg" || kind === "html" ? Promise.resolve("") : r.text()).then(function (v) { return { ok: true, v: v }; });
      return r.text().then(function (t) { return { ok: false, code: r.headers.get("X-Blob-Error") || "fetch-failed", detail: t.trim() || r.status + " " + r.statusText }; });
    }, function (e) { return { ok: false, code: "fetch-failed", detail: String(e && e.message || e) }; }).then(function (res) {
      if (!res.ok && res.code === "fetch-failed") delete blobCache[url]; // transient: the next render retries
      return res;
    });
    return blobCache[url];
  }

  function norm(raw) {
    var r = raw && typeof raw === "object" ? raw : {};
    var sev = str(r.severity).toLowerCase();
    var it = {
      ask: proseRef(r.ask) ? "" : str(r.ask), context: proseRef(r.context) ? "" : str(r.context), default: str(r["default"]), status: str(r.status).toLowerCase() || "open",
      severity: SEV.indexOf(sev) >= 0 ? sev : "", since: str(r.since), expires: str(r.expires),
      order: r.order == null || r.order === "" || isNaN(Number(r.order)) ? null : Number(r.order),
      answer: str(r.answer), elaborate: str(r.elaborate), elaboration: str(r.elaboration), resolved: str(r.resolved),
      pr: str(r.pr).trim(), where: str(r.where).replace(/\s+/g, " ").trim(), read: str(r.read).trim(),
      noDefault: r.no_default === true || r.no_default === "true", noDefaultNote: "",
    };
    // default "no_default" (optionally "no_default (needed by ...)") is the asker spelling no_default: true (12-04)
    var nd = /^\s*no_default\b\s*(.*)$/i.exec(it["default"]);
    if (nd) { it.noDefault = true; it["default"] = ""; it.noDefaultNote = nd[1].replace(/^\((.*)\)$/, "$1").trim(); }
    it.unread = it.status === "open" && !it.read;
    // the asker answered his "ask to elaborate" and the question waits on him again (11-20: troupe-service-key, onboarding-speed)
    it.replied = (it.status === "open" || it.status === "elaborate") && !!it.elaborate && !!it.elaboration;
    // a prose section may be a repository blob (11-19: an entity's prose sections are repository blobs): ask / context = {"$blob", kind md|txt}
    it.askBlob = proseRef(r.ask); it.contextBlob = proseRef(r.context);
    it.title = str(r.title).trim() || firstLine(it.ask, true) || (it.askBlob ? it.askBlob.alt || it.askBlob.path || it.askBlob.ref : ""); // a title wraps; it is never cut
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
      return { id: id, label: str(o.label) || id, detail: str(o.detail), "default": o["default"] === true || o["default"] === "true",
        recommended: o.recommended === true || o.recommended === "true" };
    });
    it.evidence = arr(r.evidence).map(function (e) {
      e = obj(e) || (typeof e === "string" ? { quote: e } : {});
      var u = str(e.url).trim();
      return { quote: str(e.quote), url: u, safe: SAFE.test(u), source: str(e.source) };
    }).filter(function (e) { return e.quote || e.url; });
    var bl = Array.isArray(r.blob) || (typeof r.blob === "string" && /^\s*\[/.test(r.blob)) ? arr(r.blob) : r.blob == null ? [] : [r.blob];
    it.blobs = bl.map(blobRef).filter(Boolean);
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

  // ---- a small highlighter: comments, strings, numbers, keywords per family; diff by line ----
  var KW = {
    c: "break case catch class const continue default defer do else enum export extends false finally fn for func function go if impl import in interface let loop match mod mut new nil null package pub range return self select static struct super switch this throw true try type typeof use var void while yield async await as from",
    nix: "let in with rec inherit if then else assert or import true false null",
    py: "and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield",
    sh: "if then else elif fi for while until do done case esac function in return local export set unset exit echo true false",
    sql: "select from where and or not insert into values update set delete create table join left right inner outer on group by order limit having as null is in like distinct union all",
    json: "true false null",
    yaml: "true false null yes no on off",
  };
  var FAM = { go: "c", js: "c", javascript: "c", ts: "c", typescript: "c", tsx: "c", jsx: "c", rust: "c", rs: "c", c: "c", cpp: "c", "c++": "c", cs: "c", csharp: "c",
    java: "c", kotlin: "c", swift: "c", css: "c", scss: "c", nix: "nix", python: "py", py: "py", sh: "sh", bash: "sh", shell: "sh", zsh: "sh", fish: "sh",
    toml: "yaml", yaml: "yaml", yml: "yaml", ini: "yaml", json: "json", jsonc: "json", sql: "sql", kusto: "sql", kql: "sql" };
  var LEX = {
    c: { line: "//", block: ["/*", "*/"], q: "\"'`" },
    nix: { line: "#", block: ["/*", "*/"], q: "\"" },
    py: { line: "#", q: "\"'" },
    sh: { line: "#", q: "\"'" },
    yaml: { line: "#", q: "\"'" },
    json: { q: "\"" },
    sql: { line: "--", block: ["/*", "*/"], q: "'\"" },
  };
  function span(cls, text) { var e = document.createElement("span"); e.className = cls; e.textContent = text; return e; }
  function highlight(code, lang) {
    var f = document.createDocumentFragment(), l = str(lang).toLowerCase();
    code = str(code);
    if (l === "diff" || l === "patch") {
      code.split("\n").forEach(function (line, i) {
        if (i) f.append("\n");
        var c = /^(\+\+\+|---|@@|diff |index )/.test(line) ? "z2-hl-meta" : line.charAt(0) === "+" ? "z2-hl-add" : line.charAt(0) === "-" ? "z2-hl-del" : null;
        f.append(c ? span(c, line) : line);
      });
      return f;
    }
    var fam = FAM[l];
    if (!fam) { f.append(code); return f; }
    var lx = LEX[fam], kw = {};
    KW[fam].split(" ").forEach(function (w) { kw[w] = 1; });
    var i = 0, n = code.length, plain = "";
    function flush() { if (plain) { f.append(plain); plain = ""; } }
    while (i < n) {
      var ch = code.charAt(i), rest;
      if (lx.line && code.startsWith(lx.line, i)) {
        var e1 = code.indexOf("\n", i); e1 = e1 < 0 ? n : e1;
        flush(); f.append(span("z2-hl-c", code.slice(i, e1))); i = e1; continue;
      }
      if (lx.block && code.startsWith(lx.block[0], i)) {
        var e2 = code.indexOf(lx.block[1], i + lx.block[0].length); e2 = e2 < 0 ? n : e2 + lx.block[1].length;
        flush(); f.append(span("z2-hl-c", code.slice(i, e2))); i = e2; continue;
      }
      if (lx.q.indexOf(ch) >= 0) {
        var j = i + 1;
        while (j < n && code.charAt(j) !== ch && !(ch !== "`" && code.charAt(j) === "\n")) j += code.charAt(j) === "\\" ? 2 : 1;
        j = Math.min(n, j + 1);
        flush(); f.append(span("z2-hl-s", code.slice(i, j))); i = j; continue;
      }
      rest = /^(?:0[xX][0-9a-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(code.slice(i, i + 40));
      if (rest && !/[\w$]/.test(code.charAt(i - 1) || "")) { flush(); f.append(span("z2-hl-n", rest[0])); i += rest[0].length; continue; }
      rest = /^[A-Za-z_$][\w$-]*/.exec(code.slice(i, i + 64));
      if (rest) {
        var w = rest[0].replace(/-+$/, "");
        if (fam !== "nix" && fam !== "yaml") w = w.replace(/-.*$/, "");
        if (kw[fam === "sql" ? w.toLowerCase() : w]) { flush(); f.append(span("z2-hl-k", w)); }
        else plain += w;
        i += w.length; continue;
      }
      plain += ch; i++;
    }
    flush();
    return f;
  }

  // ---- one card ----
  var seq = 0;
  function card(opt) {
    var id = str(opt.id), md = opt.md, n = ++seq;
    // one prose section: text through md, or a repository blob fetched once per ref (a re-render of the same ref keeps what it shows)
    function prose(node, text, b) {
      var ref = b ? b.ref : "";
      if (b && node.getAttribute("data-blob") === ref) return;
      if (b) node.setAttribute("data-blob", ref); else node.removeAttribute("data-blob");
      node.classList.toggle("z2-el-blobtext", !!b);
      if (!b) { md(node, text); return; }
      var fail = function (code, detail) {
        node.textContent = "";
        var p = el("p", "z2-el-ro z2-el-err");
        p.append(el("strong", null, "Text error " + code + ": "), detail + " (" + ref + ")");
        node.append(p);
      };
      var url = !b.err && opt.blobUrl ? opt.blobUrl(b) : null;
      if (b.err) return fail(b.err, b.detail);
      if (!url) { node.textContent = (b.alt ? b.alt + ": " : "") + ref + " (this page cannot show it)"; return; }
      node.textContent = "loading " + ref;
      fetchBlob(url, b.kind).then(function (res) {
        if (node.getAttribute("data-blob") !== ref) return; // the item moved on to other text meanwhile
        if (!res.ok) { if (res.code === "fetch-failed") node.removeAttribute("data-blob"); return fail(res.code, res.detail); }
        if (b.kind === "md") md(node, res.v);
        else { node.textContent = ""; node.append(el("pre", "z2-el-pre", res.v)); }
      });
    }
    var fmt = opt.fmtTime || fmtDefault, prHref = opt.prHref || prHrefDefault;
    var L = Object.assign({ answer: "Answer", elaborate: "Ask to elaborate", yours: "Your answer", asked: "You asked", resolved: "Resolved",
      none: "If no answer", choose: "Choose one (or write your own)",
      nodef: "No timeout: this waits for you (no default is taken)", unread: "unread", replied: "replied to you", evidence: "Evidence" }, opt.labels || {});
    var node = el("article", "z2-el");
    node.dataset.id = id;
    var head = el("header", "z2-el-head");
    var tog = el("button", "z2-el-tog");
    tog.type = "button";
    tog.setAttribute("aria-expanded", "true");
    var title = el("span", "z2-el-title");
    tog.append(title);
    var chips = el("span", "z2-el-chips");
    var unread = el("span", "z2-el-chip z2-el-unread");
    var sev = el("span", "z2-el-chip z2-el-sev");
    var st = el("span", "z2-el-chip z2-el-st");
    var pr = el("a", "z2-el-chip z2-el-pr");
    pr.target = "_blank"; pr.rel = "noopener noreferrer";
    var replied = el("span", "z2-el-chip z2-el-replied");
    chips.append(unread, replied, sev, pr, st);
    var full = el("button", "z2-el-fullb", "Full screen");
    full.type = "button";
    full.setAttribute("aria-pressed", "false");
    full.addEventListener("click", function () { setFull(!node.classList.contains("z2-el-full")); });
    chips.append(full);
    head.append(tog, chips);
    var where = el("p", "z2-el-where");
    var meta = el("p", "z2-el-meta");
    var preview = el("p", "z2-el-preview");
    var body = el("div", "z2-el-body");
    body.id = "z2-el-b" + n;
    tog.setAttribute("aria-controls", body.id);
    var ask = el("div", "z2-el-ask md");
    var context = el("div", "z2-el-context md");
    var snips = el("div", "z2-el-snips");
    var links = el("ul", "z2-el-links");
    var blobBox = el("div", "z2-el-blobs");
    var evid = el("details", "z2-el-evid");
    var evSum = el("summary", "z2-el-evsum");
    var evQuotes = el("ul", "z2-el-quotes");
    evid.append(evSum, evQuotes, snips, blobBox);
    var opts = el("fieldset", "z2-el-opts");
    var clock = el("p", "z2-el-clock");
    var def = el("div", "z2-el-default md");
    var said = el("div", "z2-el-said");
    var ro = el("p", "z2-el-ro");
    var inputs = el("div", "z2-el-inputs");
    var nodef = el("p", "z2-el-nodef");
    body.append(ask, context, links, evid, opts, def, clock, nodef, said, ro, inputs);
    node.append(head, where, meta, preview, body);

    var chosen = null, optBtns = [], fields = {}, isOpen = true, sig = "", deadline = null, status = "open", item = null, canWrite = false;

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
      fields[name] = { ta: ta, btn: btn, msg: msg, go: go };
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
        node.dataset.unread = String(!!item.unread);
        unread.textContent = L.unread;
        unread.hidden = !item.unread;
        node.dataset.replied = String(!!item.replied);
        replied.textContent = L.replied;
        replied.hidden = !item.replied;
        where.textContent = item.where;
        where.hidden = !item.where;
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
        prose(ask, item.ask, item.askBlob);
        ask.hidden = !item.askBlob && (!item.ask || item.ask === item.title);
        prose(context, item.context, item.contextBlob);
        context.hidden = !item.contextBlob && !item.context;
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
          var code = el("code", sn.lang ? "language-" + sn.lang : null);
          code.append((opt.highlight || highlight)(sn.code, sn.lang) || sn.code);
          pre.append(code);
          fig.append(pre);
          snips.append(fig);
        });
        snips.hidden = !item.snippets.length;
        blobBox.textContent = "";
        item.blobs.forEach(function (bl, bi) {
          var fig2 = el("figure", "z2-el-blob"), url = !bl.err && opt.blobUrl ? opt.blobUrl(bl) : null;
          var errLine = function (code, detail) {
            var p = el("p", "z2-el-ro z2-el-err");
            p.append(el("strong", null, "Attachment error " + code + ": "), detail + " (" + bl.ref + ")");
            return p;
          };
          var cap2 = el("figcaption", "z2-el-snipcap");
          if (bl.alt) cap2.append(el("span", null, bl.alt));
          cap2.append(el("code", "z2-el-path", bl.ref));
          if (bl.err) fig2.append(errLine(bl.err, bl.detail));
          else if (!url) fig2.append(el("p", "z2-el-ro", "Attachment " + bl.ref + " (this page cannot show it)"));
          else {
            var slot = el("div", "z2-el-blobslot", "loading " + bl.ref);
            fig2.append(slot);
            fetchBlob(url, bl.kind).then(function (res) {
              slot.textContent = "";
              if (!res.ok) { slot.append(errLine(res.code, res.detail)); return; }
              if (bl.kind === "svg") {
                var img = el("img");
                img.alt = bl.alt || bl.ref;
                img.decoding = "async";
                img.referrerPolicy = "no-referrer";
                img.addEventListener("error", function () { img.replaceWith(errLine("bad-content", "the file is not a picture the browser can show")); });
                img.src = url; // the checked URL itself (kit CSP has no blob: images); the browser caches it (private, 1 d)
                slot.append(img);
              } else if (bl.kind === "html") {
                var fr = el("iframe");
                fr.setAttribute("sandbox", "");
                fr.title = bl.alt || bl.ref;
                fr.referrerPolicy = "no-referrer";
                fr.src = url;
                slot.append(fr);
              } else if (bl.kind === "md" && opt.md) {
                var d = el("div", "z2-el-md z2-el-blobtext");
                opt.md(d, res.v, {});
                slot.append(d);
              } else {
                var pre = el("pre", "z2-el-blobtext"), code2 = el("code");
                var t = res.v;
                if (bl.kind === "json") { try { t = JSON.stringify(JSON.parse(t), null, 2); } catch (e) { /* shown as it is */ } }
                code2.append(bl.kind === "json" ? ((opt.highlight || highlight)(t, "json") || t) : t);
                pre.append(code2);
                slot.append(pre);
              }
            });
            var open = el("a", null, "open");
            open.href = url; open.target = "_blank"; open.rel = "noopener noreferrer";
            cap2.append(open);
          }
          // two refs to the same file at different commits: a diff link (the repository viewer's compare view)
          var prev = null;
          for (var pi = bi - 1; pi >= 0 && !prev; pi--) {
            var o = item.blobs[pi];
            if (!o.err && !bl.err && o.owner === bl.owner && o.repo === bl.repo && o.path === bl.path && o.sha !== bl.sha) prev = o;
          }
          var du = prev && opt.diffUrl ? opt.diffUrl(prev, bl) : null;
          if (du) {
            var dl = el("a", "z2-el-diff", "diff " + prev.sha.slice(0, 7) + "..." + bl.sha.slice(0, 7));
            dl.href = du; dl.target = "_blank"; dl.rel = "noopener noreferrer";
            cap2.append(dl);
          }
          fig2.append(cap2);
          blobBox.append(fig2);
        });
        blobBox.hidden = !item.blobs.length;
        evQuotes.textContent = "";
        item.evidence.forEach(function (e) {
          var li = el("li", "z2-el-quote");
          if (e.quote) { var bq = el("blockquote", "z2-el-bq"); md(bq, e.quote); li.append(bq); }
          var src = el("p", "z2-el-src");
          if (e.source) src.append(el("span", null, e.source));
          if (e.url && e.safe) { var qa = el("a", null, e.source ? "link" : e.url); qa.href = e.url; qa.target = "_blank"; qa.rel = "noopener noreferrer"; src.append(qa); }
          else if (e.url) src.append(el("span", null, "(" + e.url + ")"));
          if (src.childNodes.length) li.append(src);
          evQuotes.append(li);
        });
        evQuotes.hidden = !item.evidence.length;
        var nEv = item.evidence.length + item.snippets.length + item.blobs.length;
        var first = item.evidence[0] ? firstLine(item.evidence[0].quote || item.evidence[0].url) :
          item.snippets[0] ? (item.snippets[0].caption || item.snippets[0].path || firstLine(item.snippets[0].code)) :
          item.blobs[0] ? (item.blobs[0].alt || item.blobs[0].ref || "") : "";
        evSum.textContent = "";
        evSum.append(el("span", "z2-el-evn", L.evidence + " (" + nEv + ")"));
        if (first) evSum.append(el("span", "z2-el-evp", first));
        evid.hidden = !nEv;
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
        var anyRec = item.options.some(function (o) { return o.recommended; });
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
            // the asker's advice: recommended:true; with none marked, the default stands in as the recommendation (11-18)
            if (o.recommended || (!anyRec && o["default"])) b.append(el("span", "z2-el-optd", "recommended"));
            if (anyRec && o["default"]) b.append(el("span", "z2-el-optd z2-el-optdef", "if no answer"));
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
        // the timeout action only; the asker's advice is the Recommended chip on its option (review 11-20)
        if (item["default"] && !item.noDefault) def.append(md(el("div", "md"), L.none + ": " + item["default"]));
        def.hidden = !item["default"] || item.noDefault;
        nodef.textContent = L.nodef + (item.noDefaultNote ? "; " + item.noDefaultNote : "");
        nodef.hidden = !item.noDefault || !!CLOSED[status];
        said.textContent = "";
        if (item.answer) said.append(said1("z2-el-mine", L.yours, item.answer));
        if (item.elaborate) said.append(said1("z2-el-mine", L.asked, item.elaborate));
        var asker = str(ctx.asker).split(" @")[0] || "Asker";
        if (item.elaboration) said.append(said1("z2-el-theirs", asker, item.elaboration));
        if (item.resolved) said.append(said1("z2-el-theirs", L.resolved, item.resolved));
        said.hidden = !said.childNodes.length;
        var w = canWrite = !!ctx.canWrite;
        inputs.hidden = !w || !!CLOSED[status];
        ro.hidden = w;
        ro.textContent = w ? "" : str(ctx.readOnly);
      }
      var since = Date.parse(item.since);
      meta.textContent = (ctx.board ? ctx.board + " · " : "") + id + " · asked " + (isNaN(since) ? "?" : fmt(new Date(since)) + ", " + ago(Date.now() - since));
      if (item.unread) unread.textContent = L.unread + (isNaN(since) ? "" : " · " + ago(Date.now() - since).replace(/ ago$/, ""));
      tick(Date.now());
    }

    function tick(now) {
      var show = deadline != null && status === "open" && !(item && item.noDefault);
      clock.hidden = !show;
      if (!show) return;
      var left = deadline - now;
      var late = left <= 0, soon = !late && left < 10 * 60000;
      // past the deadline but still OPEN: the asker has not taken the default yet, so it still waits; say that, never a
      // red "expired" countdown on an open card (review 11-20)
      if (late) clock.textContent = "Timed out " + ago(-left) + " (at " + fmt(new Date(deadline)) + "); the default is not taken yet, so this still waits for you";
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
    // keys 1-9: the option IS the answer, sent at once (order 11-20 item 3); a note can follow with a
    function answerWith(i) {
      var b = optBtns[i];
      if (!b || inputs.hidden || !fields.answer) return false;
      setOpen(true);
      choose(b.dataset.opt);
      b.focus();
      fields.answer.go();
      return true;
    }
    // r: read marker, separate from answered (written as the time, or "" to mark unread again)
    function markRead(on) {
      if (!canWrite || !item) return false;
      if (on == null) on = !item.read;
      var m = fields.answer ? fields.answer.msg : null;
      if (m) { m.classList.remove("z2-el-err"); m.textContent = on ? "marking read" : "marking unread"; }
      Promise.resolve().then(function () { return opt.send("read", on ? new Date().toISOString().replace(/\.\d+Z$/, "Z") : "", null); }).then(function () {
        if (m) m.textContent = on ? "marked read" : "marked unread";
      }, function (e) { if (m) { m.textContent = (e && e.message) || String(e); m.classList.add("z2-el-err"); } });
      return true;
    }
    function showEvidence(on) {
      if (evid.hidden) return false;
      setOpen(true);
      evid.open = on == null ? !evid.open : !!on;
      return true;
    }
    function setFull(on) {
      if (on) { var o = document.querySelector(".z2-el.z2-el-full"); if (o && o !== node && o.z2el) o.z2el.full(false); setOpen(true); }
      node.classList.toggle("z2-el-full", !!on);
      full.setAttribute("aria-pressed", String(!!on));
      full.textContent = on ? "Close full screen" : "Full screen";
      lock();
      if (on) tog.focus();
    }
    var api = { node: node, full: setFull, isFull: function () { return node.classList.contains("z2-el-full"); }, id: id, update: update, tick: tick, open: setOpen, isOpen: function () { return isOpen; },
      focus: function () { tog.focus(); }, reply: reply, pick: pick, item: function () { return item; },
      answerWith: answerWith, markRead: markRead, evidence: showEvidence, unread: function () { return !!(item && item.unread); } };
    node.z2el = api;
    return api;
  }

  // the page under a full-screen card or list does not scroll
  function lock() { document.documentElement.classList.toggle("z2-el-lock", !!document.querySelector(".z2-el-full, .z2-el-listfull")); }

  // ---- the keyboard for a list of cards ----
  function typing(t) { return t && (t.tagName === "TEXTAREA" || t.tagName === "SELECT" || (t.tagName === "INPUT" && !/^(button|checkbox|radio)$/.test(t.type)) || t.isContentEditable); }
  function keys(list, o) {
    o = o || {};
    var help = null;
    function listFull(on) {
      if (on == null) on = !list.classList.contains("z2-el-listfull");
      if (on) cards().forEach(function (x) { if (x.isFull()) x.full(false); });
      list.classList.toggle("z2-el-listfull", on);
      lock();
      if (o.onFull) o.onFull(on);
      var c = current() || cards()[0];
      if (on && c) c.focus();
    }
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
        if (!typing(e.target)) {
          var fc = cards().filter(function (x) { return x.isFull(); })[0];
          if (fc) { fc.full(false); fc.focus(); e.preventDefault(); return; }
          if (list.classList.contains("z2-el-listfull")) { listFull(false); e.preventDefault(); return; }
        }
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
      else if (/^[1-9]$/.test(k) && c) { if (!c.answerWith(Number(k) - 1)) return; }
      else if (k === "r" && c) { if (!c.markRead()) return; }
      else if (k === "v" && c) { if (!c.evidence()) return; }
      else if (k === "/" && o.search) o.search.focus();
      else if (k === "s" && o.sort) o.sort.focus();
      else if (k === "f" && c) c.full(!c.isFull());
      else if (k === "F") listFull();
      else if (k === "?") toggleHelp();
      else return;
      e.preventDefault();
    });
    return { help: toggleHelp, full: listFull, keys: KEYS };
  }

  root.z2 = Object.assign(root.z2 || {}, {
    elicit: { highlight: highlight, norm: norm, SORTS: SORTS, SEVERITIES: SEV, compare: compare, card: card, keys: keys, ago: ago, _prKey: prKey },
  });
})(typeof window !== "undefined" ? window : globalThis);
