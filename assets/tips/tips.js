(function (root) {
  "use strict";
  var SVGNS = "http://www.w3.org/2000/svg";

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }

  function svgEl(tag, attrs) {
    var n = document.createElementNS(SVGNS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] != null) n.setAttribute(k, String(attrs[k]));
      });
    }
    return n;
  }

  function createRuleManager() {
    var sheet = null;
    var indices = {};
    function ensureSheet() {
      if (sheet) return sheet;
      if (typeof document === "undefined" || !document.styleSheets) return null;
      for (var i = 0; i < document.styleSheets.length; i++) {
        try {
          var s = document.styleSheets[i];
          if (s && s.cssRules != null) { sheet = s; return sheet; }
        } catch (_) {}
      }
      return null;
    }
    return {
      place: function (slotId, left, top, zIndex) {
        var x = Math.round(left), y = Math.round(top), z = zIndex || 40;
        var s = ensureSheet();
        if (!s) return { left: x, top: y, zIndex: z };
        var sel = "#" + slotId;
        var ruleText = sel + " { left: " + x + "px; top: " + y + "px; z-index: " + z + "; }";
        if (indices[slotId] != null && s.cssRules[indices[slotId]] && s.cssRules[indices[slotId]].selectorText === sel) {
          var st = s.cssRules[indices[slotId]].style;
          st.setProperty("left", x + "px");
          st.setProperty("top", y + "px");
          st.setProperty("z-index", String(z));
        } else {
          var idx = s.insertRule(ruleText, s.cssRules.length);
          indices[slotId] = idx;
        }
        return { left: x, top: y, zIndex: z };
      }
    };
  }

  var tipEngineCounter = 0;

  function tips(opts) {
    opts = opts || {};
    var lockDelay = opts.lockDelay != null ? opts.lockDelay : 700;
    var hoverIntent = opts.hoverIntent != null ? opts.hoverIntent : 110;
    var bridgeGrace = opts.bridgeGrace != null ? opts.bridgeGrace : 340;
    var swapGrace = opts.swapGrace != null ? opts.swapGrace : 320;
    var skipDelay = opts.skipDelay != null ? opts.skipDelay : 500;
    var lastClose = -1e9;
    var engineId = ++tipEngineCounter;
    var quiet = 0;
    var storeKey = opts.storeKey || "z2.tips";
    var enabled = opts.enabled !== false;
    try { if (typeof localStorage !== "undefined" && localStorage.getItem(storeKey) === "off") enabled = false; } catch (_) {}
    var held = 0;
    var lastPointer = "mouse";
    var rules = createRuleManager();
    var bindings = new WeakMap();
    var stack = [];
    var intentTimer = 0;
    var pendingTarget = null;
    var nowFn = opts.now || function () { return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now(); };
    var raf = opts.raf || (typeof requestAnimationFrame === "function" ? requestAnimationFrame : function (fn) { return setTimeout(fn, 16); });
    var caf = opts.caf || (typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : clearTimeout);

    function anchorBox(el) {
      var r = el.getBoundingClientRect();
      var row = el.closest && el.closest("[role=button], tr, li, .z2-kpi");
      var rr = row && row !== el ? row.getBoundingClientRect() : r;
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, rowTop: Math.min(r.top, rr.top), rowBottom: Math.max(r.bottom, rr.bottom) };
    }

    function clampPosition(rect, tipW, tipH, depth) {
      var vw = typeof window !== "undefined" && window.innerWidth ? window.innerWidth : 1280;
      var vh = typeof window !== "undefined" && window.innerHeight ? window.innerHeight : 800;
      var margin = 8;
      if (vw <= 520 && rect.rowBottom != null) {
        var inset = typeof document !== "undefined" ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--z-sticky-h")) || 0 : 0;
        var below = vh - margin - tipH;
        var sheetTop = rect.rowBottom + margin <= below ? below : Math.max(inset + margin, rect.rowTop - tipH - margin);
        return { left: margin, top: Math.max(margin, sheetTop) };
      }
      var left = rect.left + depth * 12;
      var top = rect.bottom + 8;
      if (top + tipH > vh - margin && rect.top - tipH - 8 >= margin) {
        top = rect.top - tipH - 8;
      }
      if (left + tipW > vw - margin) left = vw - tipW - margin;
      if (left < margin) left = margin;
      if (top + tipH > vh - margin) top = Math.max(margin, vh - tipH - margin);
      if (top < margin) top = margin;
      return { left: left, top: top };
    }

    function cancelAncestorsLeave(upToDepth) {
      for (var i = 0; i <= upToDepth && i < stack.length; i++) {
        if (stack[i] && stack[i].leaveTimer) {
          clearTimeout(stack[i].leaveTimer);
          stack[i].leaveTimer = 0;
        }
      }
    }

    function closeFrom(depth) {
      if (stack.length > depth) lastClose = nowFn();
      while (stack.length > depth) {
        var entry = stack.pop();
        if (entry.rafId) caf(entry.rafId);
        if (entry.leaveTimer) clearTimeout(entry.leaveTimer);
        if (entry.swapTimer) clearTimeout(entry.swapTimer);
        if (entry.node && entry.node.parentNode) entry.node.parentNode.removeChild(entry.node);
        if (entry.describes && entry.describes.removeAttribute && entry.describes.getAttribute("aria-describedby") === entry.slotId) entry.describes.removeAttribute("aria-describedby");
      }
    }

    function lockEntry(entry, pinHard) {
      if (!entry) return;
      entry.locked = true;
      if (pinHard) entry.pinned = true;
      entry.node.dataset.locked = "true";
      if (entry.node.classList) entry.node.classList.toggle("z2-pinned", Boolean(entry.pinned));
      entry.timerFill.setAttribute("width", "200");
      entry.badge.textContent = entry.pinned ? "PINNED · Esc" : "LOCKED · drag · Esc";
      entry.closeBtn.hidden = false;
    }

    function scheduleLeave(entry, delay) {
      if (!entry || entry.pinned) return;
      if (entry.leaveTimer) clearTimeout(entry.leaveTimer);
      entry.leaveTimer = setTimeout(function () {
        var idx = stack.indexOf(entry);
        if (idx < 0) return;
        for (var k = idx + 1; k < stack.length; k++) {
          if (stack[k].hovered || stack[k].pinned) return;
        }
        if (!entry.hovered) closeFrom(idx);
      }, delay);
    }

    function buildContentFromElement(target) {
      if (bindings.has(target)) return bindings.get(target)(target);
      var tmplId = target.getAttribute && target.getAttribute("data-tip");
      if (tmplId && typeof document !== "undefined" && document.getElementById) {
        var tmpl = document.getElementById(tmplId);
        if (tmpl) {
          var titleAttr = target.getAttribute("data-tip-title") || tmpl.getAttribute("data-title") || "";
          var frag = tmpl.content ? tmpl.content.cloneNode(true) : tmpl.cloneNode(true);
          return { title: titleAttr, body: frag };
        }
      }
      var text = target.getAttribute && target.getAttribute("data-tip-text");
      if (text) {
        var own = (target.getAttribute("aria-label") || target.textContent || "").replace(/\s+/g, " ").trim();
        if (own.length > 48 || own === text) own = "";
        return {
          title: target.getAttribute("data-tip-title") || own,
          body: text
        };
      }
      return null;
    }

    function renderSpecInto(bodyHost, spec) {
      if (spec.body) {
        if (typeof spec.body === "string") bodyHost.appendChild(el("p", null, spec.body));
        else bodyHost.appendChild(spec.body);
      }
      if (spec.kv && spec.kv.length) {
        var dl = el("dl", "z2-tip-kv");
        spec.kv.forEach(function (pair) {
          if (!pair || pair[1] == null || pair[1] === "") return;
          dl.append(el("dt", null, String(pair[0])), el("dd", null, String(pair[1])));
        });
        bodyHost.appendChild(dl);
      }
      if (spec.actions && spec.actions.length) {
        var act = el("div", "z2-tip-actions");
        spec.actions.forEach(function (a) {
          var b = el("button", "z2-btn", a.label);
          b.type = "button";
          b.addEventListener("click", function (ev) {
            ev.stopPropagation();
            if (a.onClick) a.onClick();
            if (a.closeOnRun !== false) closeFrom(0);
          });
          act.appendChild(b);
        });
        bodyHost.appendChild(act);
      }
    }

    function specOf(cfg) {
      if (cfg.spec) return cfg.spec;
      if (typeof cfg.build === "function") return cfg.build();
      return null;
    }

    function startTimer(entry) {
      if (entry.rafId) caf(entry.rafId);
      entry.rafId = 0;
      entry.start = nowFn();
      entry.timerFill.setAttribute("width", "0");
      var delay = entry.lockDelay;
      if (delay <= 0) { lockEntry(entry, false); return; }
      var tick = function () {
        if (stack.indexOf(entry) < 0 || entry.locked) return;
        var pct = Math.max(0, Math.min(1, (nowFn() - entry.start) / delay));
        entry.timerFill.setAttribute("width", (200 * pct).toFixed(1));
        if (pct >= 1) { lockEntry(entry, false); return; }
        entry.rafId = raf(tick);
      };
      entry.rafId = raf(tick);
    }

    function placeEntry(entry) {
      var r = entry.node.getBoundingClientRect ? entry.node.getBoundingClientRect() : { width: 280, height: 140 };
      var p = clampPosition(entry.anchorRect || { left: 24, top: 24, bottom: 44, right: 120 }, r.width || 280, r.height || 140, entry.depth);
      entry.coords = rules.place(entry.slotId, p.left, p.top, 40 + entry.depth);
    }

    function refill(entry, cfg, spec) {
      entry.key = cfg.key;
      entry.anchor = cfg.anchor || null;
      entry.anchorRect = cfg.anchorRect;
      entry.titleEl.textContent = spec.title || "";
      entry.titleEl.hidden = !spec.title;
      entry.bodyHost.replaceChildren();
      renderSpecInto(entry.bodyHost, spec);
      placeEntry(entry);
    }

    function openEntry(cfg) {
      var depth = cfg.depth || 0;
      var cur = stack[depth];
      if (cur && cur.key === cfg.key) {
        cancelAncestorsLeave(depth);
        if (cur.swapTimer) { clearTimeout(cur.swapTimer); cur.swapTimer = 0; cur.pendingSwap = null; }
        if (cfg.pin) lockEntry(cur, true);
        return cur;
      }
      if (cur && cfg.group && cur.group === cfg.group && !cfg.pin) {
        if (!cur.locked) {
          var fresh = specOf(cfg);
          if (!fresh) return cur;
          closeFrom(depth + 1);
          cancelAncestorsLeave(depth);
          refill(cur, cfg, fresh);
          startTimer(cur);
          return cur;
        }
        if (cur.pinned || cur.hovered) return cur;
        cur.pendingSwap = cfg;
        if (!cur.swapTimer) {
          cur.swapTimer = setTimeout(function () {
            cur.swapTimer = 0;
            var next = cur.pendingSwap;
            cur.pendingSwap = null;
            if (!next || cur.hovered || cur.pinned || stack.indexOf(cur) < 0) return;
            closeFrom(depth);
            openEntry(next);
          }, swapGrace);
        }
        return cur;
      }
      for (var d = depth; d < stack.length; d++) {
        if (stack[d].pinned && !cfg.forceReplace) return stack[d];
      }
      var spec = specOf(cfg);
      if (!spec) return null;
      closeFrom(depth);
      cancelAncestorsLeave(depth);

      var slotId = "z2-tip-slot-" + engineId + "-" + depth;
      var tip = el("div", "z2-tip");
      tip.id = slotId;
      tip.setAttribute("role", "tooltip");
      tip.dataset.depth = String(depth);
      tip.dataset.locked = "false";

      var timerSvg = svgEl("svg", { viewBox: "0 0 200 3", preserveAspectRatio: "none", class: "z2-tip-timer", "aria-hidden": "true" });
      var timerBg = svgEl("rect", { x: 0, y: 0, width: 200, height: 3, class: "z2-tip-timer-bg" });
      var timerFill = svgEl("rect", { x: 0, y: 0, width: 0, height: 3, class: "z2-tip-timer-fill" });
      timerSvg.append(timerBg, timerFill);

      var inner = el("div", "z2-tip-inner");
      var head = el("div", "z2-tip-head");
      var titleEl = el("p", "z2-tip-title", spec.title || "");
      titleEl.hidden = !spec.title;
      var rightHead = el("div", "z2-pager-actions");
      var badge = el("span", "z2-tip-badge", "Rest to lock");
      var closeBtn = el("button", "z2-tip-close", "x");
      closeBtn.type = "button";
      closeBtn.setAttribute("aria-label", "Close tooltip");
      closeBtn.hidden = true;
      rightHead.append(badge, closeBtn);
      head.append(titleEl, rightHead);

      var bodyHost = el("div", "z2-tip-body");
      renderSpecInto(bodyHost, spec);
      inner.append(head, bodyHost);
      tip.append(timerSvg, inner);

      var hostRoot = (typeof document !== "undefined" && document.body) || opts.mount;
      if (hostRoot) hostRoot.appendChild(tip);

      var entry = {
        key: cfg.key,
        group: cfg.group || "",
        lockDelay: cfg.lockDelay != null ? cfg.lockDelay : lockDelay,
        titleEl: titleEl,
        bodyHost: bodyHost,
        head: head,
        swapTimer: 0,
        pendingSwap: null,
        dragged: false,
        depth: depth,
        anchor: cfg.anchor || null,
        anchorRect: cfg.anchorRect,
        node: tip,
        slotId: slotId,
        timerFill: timerFill,
        badge: badge,
        closeBtn: closeBtn,
        locked: false,
        pinned: false,
        hovered: false,
        start: nowFn(),
        rafId: 0,
        leaveTimer: 0,
        coords: { left: 8, top: 8 }
      };

      closeBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        var idx = stack.indexOf(entry);
        if (idx >= 0) closeFrom(idx);
      });

      tip.addEventListener("pointerenter", function () {
        entry.hovered = true;
        cancelAncestorsLeave(entry.depth);
        if (entry.swapTimer) { clearTimeout(entry.swapTimer); entry.swapTimer = 0; entry.pendingSwap = null; }
      });
      head.addEventListener("pointerdown", function (ev) {
        if (!entry.locked || ev.button !== 0 || (ev.target.closest && ev.target.closest(".z2-tip-close"))) return;
        ev.preventDefault();
        ev.stopPropagation();
        var sx = ev.clientX, sy = ev.clientY, ox = entry.coords.left, oy = entry.coords.top, frame = 0, lx = sx, ly = sy;
        if (head.setPointerCapture) head.setPointerCapture(ev.pointerId);
        tip.classList.add("z2-dragging");
        lockEntry(entry, true);
        var move = function (mv) {
          lx = mv.clientX; ly = mv.clientY;
          if (frame) return;
          frame = raf(function () {
            frame = 0;
            var r = tip.getBoundingClientRect();
            var vw = window.innerWidth, vh = window.innerHeight;
            var nx = Math.max(4 - r.width + 60, Math.min(vw - 60, ox + lx - sx));
            var ny = Math.max(4, Math.min(vh - 28, oy + ly - sy));
            entry.coords = rules.place(entry.slotId, nx, ny, 40 + entry.depth);
            entry.dragged = true;
          });
        };
        var up = function () {
          head.removeEventListener("pointermove", move);
          head.removeEventListener("pointerup", up);
          head.removeEventListener("pointercancel", up);
          tip.classList.remove("z2-dragging");
        };
        head.addEventListener("pointermove", move);
        head.addEventListener("pointerup", up);
        head.addEventListener("pointercancel", up);
      });
      tip.addEventListener("pointerleave", function () {
        entry.hovered = false;
        scheduleLeave(entry, 240);
      });
      tip.addEventListener("mousedown", function (ev) {
        if (ev.button === 1) {
          ev.preventDefault();
          lockEntry(entry, true);
        }
      });

      var tipRect = tip.getBoundingClientRect ? tip.getBoundingClientRect() : { width: 280, height: 140 };
      var placed = clampPosition(cfg.anchorRect || { left: 24, top: 24, bottom: 44, right: 120 }, tipRect.width || 280, tipRect.height || 140, depth);
      entry.coords = rules.place(slotId, placed.left, placed.top, 40 + depth);

      stack.push(entry);
      if (cfg.anchor && cfg.anchor.setAttribute && cfg.anchor.removeAttribute) {
        entry.describes = cfg.anchor;
        cfg.anchor.setAttribute("aria-describedby", slotId);
      }

      if (cfg.pin) lockEntry(entry, true);
      else startTimer(entry);
      return entry;
    }

    function findTrigger(target) {
      var cur = target;
      while (cur && cur !== document) {
        if (bindings.has(cur)) return cur;
        if (cur.getAttribute && (cur.getAttribute("data-tip") || cur.getAttribute("data-tip-text"))) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    function depthForTrigger(trigger) {
      var cur = trigger;
      while (cur && cur !== document) {
        if (cur.classList && cur.classList.contains("z2-tip") && cur.dataset && cur.dataset.depth != null) {
          return Number(cur.dataset.depth) + 1;
        }
        cur = cur.parentNode;
      }
      return 0;
    }

    function triggerEnter(trigger, pinImmediate) {
      if (!enabled && !pinImmediate) return null;
      var depth = depthForTrigger(trigger);
      if (depth > 0 && stack[depth - 1] && !stack[depth - 1].locked) return null;
      var spec = buildContentFromElement(trigger);
      if (!spec) return null;
      var rect = trigger.getBoundingClientRect ? anchorBox(trigger) : { left: 20, top: 20, bottom: 40, right: 100 };
      return openEntry({
        key: trigger,
        depth: depth,
        anchor: trigger,
        anchorRect: rect,
        spec: spec,
        pin: pinImmediate,
        forceReplace: pinImmediate
      });
    }

    if (typeof document !== "undefined" && document.addEventListener) {
      var pressTimer = 0;
      var isAction = function (t) {
        return Boolean(t && t.matches && t.matches("button, a[href], select, input, [role=button]") && !(t.classList && t.classList.contains("z2-term")));
      };
      document.addEventListener("pointerdown", function (e) {
        held = e.buttons || 1;
        lastPointer = e.pointerType || "mouse";
        clearTimeout(pressTimer);
        if (e.pointerType === "touch") {
          var pressed = findTrigger(e.target);
          if (pressed && isAction(pressed)) {
            pressTimer = setTimeout(function () {
              pressTimer = 0;
              closeFrom(depthForTrigger(pressed));
              triggerEnter(pressed, true);
            }, 500);
          }
        }
        if (e.target && e.target.closest && e.target.closest(".z2-tip")) return;
        for (var i = stack.length - 1; i >= 0; i--) {
          if (!stack[i].locked) closeFrom(i);
        }
        clearTimeout(intentTimer);
        pendingTarget = null;
      }, true);
      document.addEventListener("pointerup", function (e) { held = e.buttons || 0; clearTimeout(pressTimer); }, true);
      document.addEventListener("pointercancel", function () { held = 0; clearTimeout(pressTimer); }, true);
      document.addEventListener("contextmenu", function () { held = 0; }, true);

      document.addEventListener("pointerover", function (e) {
        if (!enabled || e.buttons || held) return;
        var trig = findTrigger(e.target);
        if (!trig) return;
        if (pendingTarget === trig) return;
        clearTimeout(intentTimer);
        pendingTarget = trig;
        intentTimer = setTimeout(function () {
          pendingTarget = null;
          if (held || !enabled) return;
          triggerEnter(trig, false);
        }, stack.length || nowFn() - lastClose < skipDelay ? Math.min(hoverIntent, 60) : hoverIntent);
      });

      document.addEventListener("pointerout", function (e) {
        if (e.pointerType === "touch") return;
        var trig = findTrigger(e.target);
        if (!trig) return;
        if (e.relatedTarget && trig.contains && trig.contains(e.relatedTarget)) return;
        if (pendingTarget === trig) {
          clearTimeout(intentTimer);
          pendingTarget = null;
        }
        for (var i = 0; i < stack.length; i++) {
          if (stack[i].anchor === trig) {
            scheduleLeave(stack[i], stack[i].locked ? bridgeGrace : 120);
          }
        }
      });

      document.addEventListener("auxclick", function (e) {
        if (e.button !== 1) return;
        var trig = findTrigger(e.target);
        if (!trig) return;
        e.preventDefault();
        triggerEnter(trig, true);
      });

      document.addEventListener("click", function (e) {
        var insideTip = e.target && e.target.closest && e.target.closest(".z2-tip");
        if (insideTip) return;
        var trig = findTrigger(e.target);
        if (lastPointer === "touch") {
          var open = -1;
          for (var oi = 0; oi < stack.length; oi++) if (stack[oi].anchor === trig) open = oi;
          if (trig && isAction(trig)) {
            if (open < 0) closeFrom(depthForTrigger(trig));
          } else if (trig && open < 0) {
            closeFrom(depthForTrigger(trig));
            triggerEnter(trig, true);
          } else {
            closeFrom(open >= 0 ? open : 0);
          }
          return;
        }
        if (trig && trig.classList && trig.classList.contains("z2-term")) {
          e.preventDefault();
          triggerEnter(trig, true);
          return;
        }
        for (var ci = stack.length - 1; ci >= 0; ci--) {
          if (!stack[ci].pinned) closeFrom(ci);
        }
      });

      document.addEventListener("focusin", function (e) {
        if (!enabled || held || quiet || lastPointer === "touch") return;
        var trig = findTrigger(e.target);
        if (trig) triggerEnter(trig, false);
      });

      document.addEventListener("focusout", function (e) {
        var trig = findTrigger(e.target);
        if (!trig) return;
        for (var i = 0; i < stack.length; i++) {
          if (stack[i].anchor === trig) scheduleLeave(stack[i], stack[i].locked ? bridgeGrace : 120);
        }
      });

      document.addEventListener("keydown", function (e) {
        lastPointer = "keyboard";
        if (e.key === "Escape" && stack.length) {
          e.stopPropagation();
          closeFrom(stack.length - 1);
        }
      });

      if (typeof window !== "undefined" && window.addEventListener) {
        var reclamp = function () {
          stack.forEach(function (entry) {
            if (entry.dragged) return;
            if (entry.anchor && entry.anchor.getBoundingClientRect) {
              entry.anchorRect = anchorBox(entry.anchor);
            }
            var r = entry.node.getBoundingClientRect ? entry.node.getBoundingClientRect() : { width: 280, height: 140 };
            var p = clampPosition(entry.anchorRect || { left: 24, top: 24, bottom: 44, right: 120 }, r.width || 280, r.height || 140, entry.depth);
            entry.coords = rules.place(entry.slotId, p.left, p.top, 40 + entry.depth);
          });
        };
        window.addEventListener("resize", reclamp);
        window.addEventListener("scroll", reclamp, true);
      }
    }

    return {
      bind: function (node, fn) {
        if (node && typeof fn === "function") bindings.set(node, fn);
      },
      openAt: function (cfg) {
        if ((!enabled || held) && !cfg.pin) return null;
        return openEntry({
          key: cfg.key,
          group: cfg.group || "",
          lockDelay: cfg.lockDelay,
          depth: cfg.depth || 0,
          anchor: cfg.anchor || null,
          anchorRect: cfg.anchorRect,
          spec: cfg.spec,
          build: cfg.build,
          pin: Boolean(cfg.pin),
          forceReplace: Boolean(cfg.forceReplace)
        });
      },
      enabled: function () { return enabled; },
      silent: function (fn) {
        quiet++;
        try { return fn(); } finally { quiet--; }
      },
      setEnabled: function (on) {
        enabled = Boolean(on);
        try { if (typeof localStorage !== "undefined") localStorage.setItem(storeKey, enabled ? "on" : "off"); } catch (_) {}
        if (!enabled) {
          for (var i = stack.length - 1; i >= 0; i--) if (!stack[i].pinned) closeFrom(i);
        }
        return enabled;
      },
      leaveKey: function (key) {
        for (var i = 0; i < stack.length; i++) {
          if (stack[i].key === key) scheduleLeave(stack[i], stack[i].locked ? bridgeGrace : 120);
        }
      },
      leaveGroup: function (group) {
        for (var i = 0; i < stack.length; i++) {
          if (stack[i].group === group) {
            if (stack[i].swapTimer) { clearTimeout(stack[i].swapTimer); stack[i].swapTimer = 0; stack[i].pendingSwap = null; }
            scheduleLeave(stack[i], stack[i].locked ? bridgeGrace : 120);
          }
        }
      },
      closeAll: function () { closeFrom(0); },
      _stack: stack,
      _triggerEnter: triggerEnter,
      _clampPosition: clampPosition
    };
  }

  root.z2 = Object.assign(root.z2 || {}, { tips: tips });
})(typeof window !== "undefined" ? window : globalThis);
