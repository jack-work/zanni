import json
import os
import sys
import time
from urllib.parse import parse_qs, unquote

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))

from playwright.sync_api import sync_playwright

import server

WIDTHS = (320, 390, 1280)
SCHEMES = ("light", "dark")
PAGES = [
    "/",
    "/hostile/",
    "/hostile/dirs/",
    "/sizes/",
    "/markers/",
    "/markers/only-marker-dir/",
    "/dupe/",
    "/media/",
    "/longdir/",
    "/deep/",
    "/unicode-dirs/",
    "/onlydirs/",
    "/onlyfiles/",
    "/nothing-here/",
    "/manydirs/",
    "/mixed/",
    "/dots/",
    "/weird/",
    "/bidi/",
    "/bidi/\u202eabc/def/",
    "/exact1999/",
    "/exact2000/",
    "/exact2001/",
    "/boom-client/",
    "/boom-conn/",
    "/boom-timeout/",
]


def deep_pages():
    deep = "/".join("d%02d" % i for i in range(60))
    long_chain = "/".join(chr(97 + i) * 40 for i in range(12))
    return ["/deep/" + deep + "/", "/deep/" + long_chain + "/", "/longdir/" + "z" * 240 + "/", "/longdir/" + "W" * 60 + "/"]


def finding(kind, page, width, scheme, detail):
    return {"kind": kind, "page": page, "width": width, "scheme": scheme, "detail": detail}


def judge(page_path, width, scheme, probe, status, console):
    out = []
    upstream_down = page_path.startswith("/boom-")
    if status != (502 if upstream_down else 200):
        out.append(finding("status", page_path, width, scheme, status))
    if probe["scrollWidth"] > probe["vw"]:
        out.append(finding("horizontal-scroll", page_path, width, scheme, {"scrollWidth": probe["scrollWidth"], "vw": probe["vw"], "offenders": probe["overflow"][:4]}))
    elif probe["overflow"]:
        out.append(finding("clipped-overflow", page_path, width, scheme, probe["overflow"][:4]))
    for c in probe["contrast"]:
        out.append(finding("contrast", page_path, width, scheme, c))
    starts = [(top, left) for left, top in probe["crumbs"]]
    if starts != sorted(starts):
        out.append(finding("crumb-order", page_path, width, scheme, probe["crumbs"]))
    for line in console:
        if upstream_down and "status of 502" in line:
            continue
        out.append(finding("console", page_path, width, scheme, line))
    if probe["announcedDecor"]:
        out.append(finding("decor-announced", page_path, width, scheme, "%d glyph and separator characters are read aloud" % probe["announcedDecor"]))
    if probe["upName"] == "..":
        out.append(finding("parent-link-name", page_path, width, scheme, "the parent link is named '..'"))
    for link in probe["links"]:
        if link["text"] == "..":
            continue
        want = link["text"].rstrip("/") if link["dir"] else link["text"]
        if link["path"].startswith("/_files/view"):
            uri = parse_qs(link["search"].lstrip("?")).get("uri", [""])[0]
            got = uri.rstrip("/").rsplit("/", 1)[-1]
            extra = link["hash"]
        else:
            got = unquote(link["path"]).rstrip("/").rsplit("/", 1)[-1]
            extra = link["search"] or link["hash"]
        if extra or got != want:
            out.append(finding("link-fidelity", page_path, width, scheme, {"text": link["text"][:60], "href": link["href"][:90], "navigates_to": link["path"][:90], "search": link["search"], "hash": link["hash"]}))
    return out


VIEWER_JS = """() => {
  const vw = document.documentElement.clientWidth;
  const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { left: Math.round(b.left), right: Math.round(b.right), width: Math.round(b.width) }; };
  return { vw, scrollWidth: document.documentElement.scrollWidth, h1: (document.querySelector('h1') || {}).textContent, h1rect: r('h1'), media: r('video, audio'), back: [...document.querySelectorAll('a')].some((a) => a.getAttribute('href').endsWith('/')), links: [...document.querySelectorAll('a')].map((a) => a.getAttribute('href')) };
}"""


def viewer_hrefs(base):
    import urllib.request
    from html.parser import HTMLParser

    class Links(HTMLParser):
        def __init__(self):
            super().__init__()
            self.out = []

        def handle_starttag(self, tag, attrs):
            d = dict(attrs)
            if tag == "a" and (d.get("href") or "").startswith("/_files/view"):
                self.out.append(d["href"])

    lk = Links()
    lk.feed(urllib.request.urlopen(base + "/media/").read().decode())
    return lk.out


def viewer_findings(browser, base, widths):
    out = []
    for scheme in SCHEMES:
        for width in widths:
            ctx = browser.new_context(viewport={"width": width, "height": 800}, color_scheme=scheme)
            for href in viewer_hrefs(base):
                page = ctx.new_page()
                resp = page.goto(base + href, wait_until="load")
                page.wait_for_timeout(300)
                v = page.evaluate(VIEWER_JS)
                if resp.status != 200:
                    out.append(finding("viewer-status", href[:80], width, scheme, resp.status))
                if v["scrollWidth"] > v["vw"]:
                    out.append(finding("viewer-horizontal-scroll", href[:80], width, scheme, {"scrollWidth": v["scrollWidth"], "h1": v["h1rect"], "media": v["media"]}))
                if not v["back"]:
                    out.append(finding("viewer-no-way-back", href[:80], width, scheme, "no link to the folder"))
                page.close()
            ctx.close()
    seen = set()
    return [f for f in out if (f["kind"], f["page"], f["width"]) not in seen and not seen.add((f["kind"], f["page"], f["width"]))]


def page_checks(path, resp, html, counts):
    out = []
    if path.startswith("/boom-"):
        if resp.status == 500:
            out.append(finding("upstream-error-500", path, 0, "-", "a storage failure other than ClientError escapes as a bare 500"))
        elif resp.status == 502 and "<html" not in html:
            out.append(finding("upstream-error-unstyled", path, 0, "-", html[:80]))
    want = counts.get(path)
    if want is not None:
        shown_truncated = "listing truncated" in html
        if shown_truncated != (want > 2000):
            out.append(finding("truncation-notice", path, 0, "-", {"entries": want, "says_truncated": shown_truncated}))
    return out


def run(base, outdir, shots=True, pages=None, widths=WIDTHS, counts=None):
    findings = []
    os.makedirs(outdir, exist_ok=True)
    probe_js = open(os.path.join(HERE, "probe.js")).read()
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox"])
        for scheme in SCHEMES:
            for width in widths:
                ctx = browser.new_context(viewport={"width": width, "height": 800}, color_scheme=scheme, device_scale_factor=1)
                for path in (pages or PAGES + deep_pages()):
                    page = ctx.new_page()
                    console = []
                    page.on("console", lambda m, c=console: c.append(m.text) if m.type in ("error", "warning") else None)
                    page.on("pageerror", lambda e, c=console: c.append("pageerror: %s" % e))
                    page.on("requestfailed", lambda r, c=console: c.append("requestfailed: %s" % r.url))
                    resp = page.goto(base + path, wait_until="load")
                    page.wait_for_timeout(150)
                    probe = page.evaluate(probe_js)
                    findings += judge(path, width, scheme, probe, resp.status, console)
                    if width == 1280 and scheme == "light":
                        findings += page_checks(path, resp, page.content(), counts or {})
                    if shots and path in ("/hostile/", "/", "/longdir/" + "z" * 240 + "/", "/nothing-here/"):
                        name = "%s-%d-%s.png" % ("root" if path == "/" else "p%d" % (abs(hash(path)) % 1000), width, scheme)
                        page.screenshot(path=os.path.join(outdir, name), full_page=False)
                    page.close()
                ctx.close()
        findings += viewer_findings(browser, base, widths)
        browser.close()
    return findings


def crawl(base, limit=150):
    import urllib.request
    seen, queue, bad = set(), ["/"], []
    from html.parser import HTMLParser

    class Links(HTMLParser):
        def __init__(self):
            super().__init__()
            self.hrefs = []

        def handle_starttag(self, tag, attrs):
            if tag == "a":
                d = dict(attrs)
                if d.get("class") == "dir" and d.get("href"):
                    self.hrefs.append(d["href"])

    while queue and len(seen) < limit:
        path = queue.pop(0)
        if path in seen:
            continue
        seen.add(path)
        try:
            r = urllib.request.urlopen(base + path)
            html = r.read().decode()
        except Exception as e:
            if not (path.startswith("/boom-") and getattr(e, "code", None) == 502):
                bad.append({"path": path, "error": str(e)})
            continue
        lk = Links()
        lk.feed(html)
        for h in lk.hrefs:
            if h not in seen and h != "/" and h != path:
                queue.append(h)
    return {"visited": len(seen), "bad": bad}


def main():
    outdir = sys.argv[1] if len(sys.argv) > 1 else server.scratch("out")
    os.makedirs(outdir, exist_ok=True)
    template = server.build_template(ROOT, os.path.join(outdir, "built.html"))
    srv, lister = server.start(template)
    base = "http://127.0.0.1:%s" % srv.effective_port
    t0 = time.time()
    fake = lister.s3
    counts = {p: fake.entry_count(p.lstrip("/")) for p in ("/exact1999/", "/exact2000/", "/exact2001/", "/bulk/", "/mixed/", "/manydirs/")}
    findings = run(base, outdir, counts=counts)
    result = {"findings": findings, "crawl": crawl(base), "seconds": round(time.time() - t0, 1)}
    json.dump(result, open(os.path.join(outdir, "findings.json"), "w"), indent=1)
    kinds = {}
    for f in findings:
        kinds.setdefault(f["kind"], []).append(f)
    for k, v in sorted(kinds.items()):
        print("%-20s %d" % (k, len(v)))
    print("crawl", result["crawl"]["visited"], "bad", len(result["crawl"]["bad"]))
    known = json.load(open(os.path.join(HERE, "known.json")))
    known_keys = {(k["kind"], k["page"]) for k in known["findings"]}
    new = [f for f in findings if (f["kind"], f["page"]) not in known_keys]
    for f in new:
        print("NEW", f["kind"], f["page"][:70], f["width"], f["scheme"], json.dumps(f["detail"])[:120])
    print("new", len(new), "known", len(findings) - len(new))
    known_crawl = {k["path"] for k in known.get("crawl", [])}
    bad = [b for b in result["crawl"]["bad"] if b["path"] not in known_crawl]
    for b in bad:
        print("NEW crawl", b["path"][:70], b["error"])
    return 1 if new or bad else 0


if __name__ == "__main__":
    sys.exit(main())
