import http.client
import json
import os
import statistics
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))

from playwright.sync_api import sync_playwright

import server

PAGES = {"small": "/sizes/", "bulk2000": "/bulk/", "mixed2000": "/mixed/"}
SCROLL_JS = """
async () => {
  const frames = [];
  let last = performance.now();
  let stop = false;
  const tick = (t) => { frames.push(t - last); last = t; if (!stop) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  await new Promise((r) => setTimeout(r, 100));
  return await new Promise((resolve) => {
    window.__stopFrames = () => { stop = true; return frames; };
    resolve(true);
  });
}
"""


def render_ms(port, path, runs=25):
    times = []
    for _ in range(runs):
        c = http.client.HTTPConnection("127.0.0.1", port)
        t = time.perf_counter()
        c.request("GET", path)
        body = c.getresponse().read()
        times.append((time.perf_counter() - t) * 1000)
        c.close()
    times.sort()
    return {"p50_ms": round(statistics.median(times), 1), "p90_ms": round(times[int(len(times) * 0.9)], 1), "bytes": len(body)}


def cpu_seconds(cdp):
    info = cdp.send("SystemInfo.getProcessInfo")["processInfo"]
    return sum(p["cpuTime"] for p in info)


def browser_run(browser, base, path, width, scheme):
    ctx = browser.new_context(viewport={"width": width, "height": 800}, color_scheme=scheme)
    page = ctx.new_page()
    cdp = browser.new_browser_cdp_session()
    t0 = time.perf_counter()
    page.goto(base + path, wait_until="load")
    if os.environ.get("BENCH_NOBOIL") == "1":
        page.add_style_tag(content=".boil-ui,.boil-text{filter:none !important}")
    nav = page.evaluate("""() => { const n = performance.getEntriesByType('navigation')[0]; const fcp = performance.getEntriesByName('first-contentful-paint')[0]; return { dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd, fcp: fcp ? fcp.startTime : null }; }""")
    page.evaluate("() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))")
    first_paint_wall = (time.perf_counter() - t0) * 1000
    page.wait_for_timeout(500)
    c0 = cpu_seconds(cdp)
    page.wait_for_timeout(4000)
    idle_cpu = (cpu_seconds(cdp) - c0) / 4.0
    page.evaluate(SCROLL_JS)
    for _ in range(40):
        page.mouse.wheel(0, 700)
        page.wait_for_timeout(25)
    frames = page.evaluate("() => window.__stopFrames()")
    frames = frames[2:] or [0]
    frames.sort()
    dom = page.evaluate("() => ({ nodes: document.getElementsByTagName('*').length, height: document.documentElement.scrollHeight })")
    ctx.close()
    return {
        "dcl_ms": round(nav["dcl"], 1),
        "load_ms": round(nav["load"], 1),
        "fcp_ms": None if nav["fcp"] is None else round(nav["fcp"], 1),
        "goto_to_two_frames_ms": round(first_paint_wall, 1),
        "idle_cpu_cores": round(idle_cpu, 3),
        "scroll_frames": len(frames),
        "scroll_p50_ms": round(statistics.median(frames), 1),
        "scroll_p95_ms": round(frames[int(len(frames) * 0.95)], 1),
        "scroll_max_ms": round(frames[-1], 1),
        "scroll_over_33ms": sum(1 for f in frames if f > 33),
        "dom_nodes": dom["nodes"],
        "doc_height": dom["height"],
    }


def main():
    label = sys.argv[1] if len(sys.argv) > 1 else "run"
    out = sys.argv[2] if len(sys.argv) > 2 else server.scratch("bench-%s.json" % label)
    runs = int(os.environ.get("BENCH_RUNS", "3"))
    template = server.build_template(ROOT, server.scratch("built.html"))
    srv, _ = server.start(template)
    port = int(srv.effective_port)
    base = "http://127.0.0.1:%d" % port
    result = {"label": label, "patch": os.environ.get("FUZZ_PATCH") or None, "server": {}, "browser": {}}
    for name, path in PAGES.items():
        result["server"][name] = render_ms(port, path)
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox"])
        for name, path in PAGES.items():
            for width, scheme in ((390, "light"), (1280, "dark")):
                samples = [browser_run(browser, base, path, width, scheme) for _ in range(runs)]
                merged = {}
                for k in samples[0]:
                    vals = [s[k] for s in samples if s[k] is not None]
                    merged[k] = round(statistics.median(vals), 3) if vals else None
                result["browser"]["%s@%d-%s" % (name, width, scheme)] = merged
        browser.close()
    json.dump(result, open(out, "w"), indent=1)
    print(json.dumps(result, indent=1))


if __name__ == "__main__":
    main()
