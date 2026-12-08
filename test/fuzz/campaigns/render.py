import json
import time

from engine import Campaign, Failure, clip

LONGTASK = """
(() => {
  window.__rt = { tasks: [], worst: 0 };
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) { window.__rt.tasks.push(Math.round(e.duration)); if (e.duration > window.__rt.worst) window.__rt.worst = e.duration; }
    }).observe({ type: 'longtask', buffered: true });
  } catch (e) {}
  const f = window.__rt.frames = { worst: 0, prev: 0 };
  const tick = (t) => {
    if (f.prev && t - f.prev > f.worst) f.worst = t - f.prev;
    f.prev = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.__pwn = 0;
})();
"""

PWN = "window.__pwn=1"

GENERATORS = {
    "long-token": lambda n: "A" * n,
    "long-url": lambda n: "https://example.test/" + "a" * n,
    "long-cjk": lambda n: "\u65e5\u672c\u8a9e" * n,
    "long-code-line": lambda n: "```\n" + "x" * n + "\n```",
    "unclosed-fence": lambda n: "```py\n" + "line\n" * min(n, 400),
    "wide-table": lambda n: "|" + "|".join("h%d" % i for i in range(min(n, 400))) + "|\n|" + "|".join("-" for _ in range(min(n, 400))) + "|\n|" + "|".join("c" * 12 for _ in range(min(n, 400))) + "|",
    "tall-table": lambda n: "| a | b |\n|---|---|\n" + "| x | y |\n" * min(n, 3000),
    "deep-quote": lambda n: "> " * min(n, 4000) + "end",
    "many-items": lambda n: "- item\n" * min(n, 6000),
    "many-hr": lambda n: "---\n" * min(n, 3000),
    "many-heads": lambda n: "".join("## head %d\n" % i for i in range(min(n, 3000))),
    "combining": lambda n: "e\u0301" * n,
    "zwj": lambda n: "\U0001F468\u200d\U0001F469\u200d\U0001F467\u200d\U0001F466" * min(n, 2000),
    "rtl-flood": lambda n: "\u05e9\u05dc\u05d5\u05dd \u202e abc \u202c " * min(n, 2000),
    "controls": lambda n: "a\u0000b\u0007c\u202ed\u2028e\u2029f\ufeff" * min(n, 500),
    "bold-unclosed": lambda n: "**a " * n,
    "link-open": lambda n: "[a" * n,
    "fence-spaces": lambda n: "``` " + " " * n + "`",
    "heading-ws": lambda n: "# a" + " " * n + "b",
    "ticks-mixed": lambda n: "".join("`" * i + "a " for i in range(1, min(n, 200) + 1)),
    "stars": lambda n: "*" * n,
    "underscores": lambda n: "_" * n,
    "pipes": lambda n: "|" * n,
    "nested-brackets": lambda n: "[" * n + "x" + "](http://a.test)",
}

SNIPPETS = [
    "Plain sentence with a **bold** word and *italic* and `code`.",
    "# Heading\n\ntext under it",
    "- one\n- two\n- three",
    "1. first\n2. second",
    "```go\nfmt.Println(1)\n```",
    "| a | b |\n|---|--:|\n| 1 | 2 |",
    "> quoted line\n> and another",
    "<script>" + PWN + "</script>",
    "<img src=x onerror=" + PWN + ">",
    "<svg onload=" + PWN + "></svg>",
    "<a href=\"javascript:" + PWN + "\">raw anchor</a>",
    "[click](javascript:" + PWN + ")",
    "[click](JaVaScRiPt:" + PWN + ")",
    "[click](  javascript:" + PWN + ")",
    "[click](data:text/html,<script>" + PWN + "</script>)",
    "[click](//evil.test/x)",
    "[click](http://a.test/x\" onmouseover=\"" + PWN + ")",
    "[click](https://a.test/x?q=1&b=2#frag)",
    "![pic](http://x.test/y.png)",
    "<http://auto.test/link>",
    "https://bare.test/path_(with)_parens.",
    "mailto:someone@example.test and someone@example.test",
    "&lt;b&gt; &amp; &#60;script&#62; &#x3c;",
    "\\*not bold\\* \\[not link\\](x)",
    "***bold italic*** and **_mixed_** and ~~strike~~",
    "line one  \nline two (hard break)",
    "term\n: definition",
    "- [ ] task\n- [x] done",
    "Footnote[^1]\n\n[^1]: the note",
    "[ref]: http://ref.test\n\n[use][ref]",
    "    indented code\n    more",
    "\t\ttabbed",
    "0\u00a01\u00a02 nbsp\u00a0run",
    "\U0001F600\U0001F44D\U0001F3FD\U0001F1EB\U0001F1F7",
    "Z\u0361\u0316\u0317\u0318\u0319a\u0300\u0301\u0302\u0303l\u0304\u0305g\u0306\u0307o",
]

END = "\n\nZZEND"


# Shapes only regress cases name: kept out of GENERATORS so every seed's plan stays as it was.
HELD_OUT = {
    "plain-hebrew": lambda n: "\u05e9\u05dc\u05d5\u05dd abc " * min(n, 2000),
    "short-paras": lambda n: "a short line\n\n" * min(n, 3000),
}


def build(parts):
    out = []
    for p in parts:
        if "s" in p:
            out.append(SNIPPETS[p["s"] % len(SNIPPETS)])
        else:
            out.append((HELD_OUT.get(p["g"]) or GENERATORS[p["g"]])(p["n"]))
    return out


FACTS = """() => {
  const sc = document.querySelector('[data-zr-scroll]');
  const turns = [...document.querySelectorAll('.nodi-turn')];
  const last = turns[turns.length - 1];
  const bad = [];
  if (last) {
    for (const el of last.querySelectorAll('*')) {
      for (const at of el.attributes) if (/^on/i.test(at.name)) bad.push('attr ' + at.name + ' on ' + el.tagName);
      if (['SCRIPT', 'IFRAME', 'OBJECT', 'EMBED', 'STYLE', 'LINK', 'META', 'FORM', 'SVG'].includes(el.tagName.toUpperCase())) bad.push('element ' + el.tagName);
      if (el.tagName === 'IMG') bad.push('img ' + (el.getAttribute('src') || '').slice(0, 40));
    }
    for (const a of last.querySelectorAll('a')) {
      const href = a.getAttribute('href') || '';
      if (!/^(https?:\\/\\/|mailto:)/i.test(href)) bad.push('href ' + href.slice(0, 60));
      if (a.target === '_blank' && !/noopener/.test(a.rel)) bad.push('target blank without noopener: ' + href.slice(0, 40));
      if (!(a.textContent || '').trim() && !a.getAttribute('aria-label')) bad.push('link with no name: ' + href.slice(0, 40));
    }
  }
  const escaping = [];
  if (last) {
    const clipped = (el) => {
      for (let p = el.parentElement; p && p !== last.parentElement; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true;
      }
      return false;
    };
    for (const el of last.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (el.textContent || '').trim() !== '' && (r.right > innerWidth + 1 || r.left < -1) && !clipped(el)) escaping.push(el.tagName + '.' + String(el.className).slice(0, 30) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
      if (escaping.length >= 3) break;
    }
  }
  return {
    pwn: window.__pwn, worst: Math.round(window.__rt.worst), tasks: window.__rt.tasks.slice(), gap: Math.round(window.__rt.frames.worst),
    sw: document.documentElement.scrollWidth, vw: innerWidth, scW: sc ? sc.scrollWidth : 0, scC: sc ? sc.clientWidth : 0,
    bad: bad.slice(0, 5), text: last ? last.textContent : '', turns: turns.length,
    escaping: escaping
  };
}"""


def busy(run):
    cdp = run.state.get("cdp")
    if not cdp:
        return None
    metrics = {m["name"]: m["value"] for m in cdp.send("Performance.getMetrics")["metrics"]}
    return metrics["TaskDuration"], time.monotonic()


class Render(Campaign):
    name = "render"
    step = 15
    profiles = ("phone", "desktop")
    init_script = LONGTASK
    tracks_composer = False
    strict_sends = False
    freeze_ms = 2500
    busy_share = 0.5
    busy_after_s = 2.0

    def start(self, run):
        run.state.update(replies=0)
        if run.engine == "chromium":
            run.state["cdp"] = run.ctx.new_cdp_session(run.page)
            run.state["cdp"].send("Performance.enable")

    def gen(self, rng, i):
        parts = []
        for _ in range(rng.choice([1, 1, 2, 3, 5])):
            if rng.random() < 0.55:
                parts.append({"s": rng.randrange(len(SNIPPETS))})
            else:
                parts.append({"g": rng.choice(sorted(GENERATORS)), "n": rng.choice([1, 5, 40, 300, 1200, 4000])})
        return {"k": "reply", "parts": parts, "sep": rng.choice(["\n\n", "\n", " "]), "chunks": rng.choice([0, 0, 0, 4, 40])}

    def extra_quiescent(self, run):
        pass

    def apply(self, run, a):
        if a["k"] != "reply":
            raise ValueError(a["k"])
        text = a["sep"].join(build(a["parts"])) + END
        page = run.page
        run.stack.reply(text, a["chunks"])
        page.evaluate("Object.assign(window.__rt.frames, { worst: 0, prev: 0 })")
        busy0 = busy(run)
        page.locator(".zr-input").click()
        page.keyboard.insert_text("go")
        if run.profile == "desktop":
            page.keyboard.press("Enter")
        else:
            page.locator(".zr-send").click(timeout=3000)
        run.state["replies"] += 1
        run.settle(timeout=180)
        page.wait_for_timeout(400)
        facts = page.evaluate(FACTS)
        if facts["pwn"]:
            raise Failure("injection", "reply ran script: %s" % clip(text, 120))
        if facts["bad"]:
            raise Failure("unsafe-markup", "%s for %s" % ("; ".join(facts["bad"]), clip(text, 120)))
        if facts["sw"] > facts["vw"] + 1 or facts["scW"] > facts["scC"] + 1:
            raise Failure("sideways-overflow", "document %d of %d, scroller %d of %d for %s" % (facts["sw"], facts["vw"], facts["scW"], facts["scC"], clip(text, 120)))
        if facts["escaping"]:
            raise Failure("content-escapes-viewport", "%s for %s" % ("; ".join(facts["escaping"]), clip(text, 120)))
        if "ZZEND" not in facts["text"]:
            raise Failure("content-lost", "the end of the reply never reached the page: %s" % clip(text, 120))
        if facts["worst"] > self.freeze_ms:
            raise Failure("main-thread-freeze", "a task held the main thread %d ms (tasks %s) for %s" % (facts["worst"], facts["tasks"][-4:], json.dumps(a["parts"])[:200]))
        if facts["gap"] > self.freeze_ms:
            raise Failure("main-thread-freeze", "no frame for %d ms for %s" % (facts["gap"], json.dumps(a["parts"])[:200]))
        spent = busy(run)
        if busy0 and spent and spent[1] - busy0[1] >= self.busy_after_s and (spent[0] - busy0[0]) / (spent[1] - busy0[1]) > self.busy_share:
            raise Failure("main-thread-freeze", "the main thread was busy %d%% of %.1f s for %s" % (100 * (spent[0] - busy0[0]) / (spent[1] - busy0[1]), spent[1] - busy0[1], json.dumps(a["parts"])[:200]))
