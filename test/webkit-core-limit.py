import os, re, sys
from playwright.sync_api import sync_playwright

def mine(pid):
    me = str(os.getpid())
    while pid not in ("0", "1"):
        if pid == me:
            return True
        try:
            pid = [l.split()[1] for l in open(f"/proc/{pid}/status") if l.startswith("PPid:")][0]
        except (OSError, IndexError):
            return False
    return False


def workers():
    found = {}
    for d in os.listdir("/proc"):
        if not d.isdigit():
            continue
        try:
            comm = open(f"/proc/{d}/comm").read().strip()
            if comm != "WPEWebProcess" or not mine(d):
                continue
            lim = [l for l in open(f"/proc/{d}/limits") if l.startswith("Max core file size")][0]
            found[d] = re.split(r"\s{2,}", lim.strip())
        except OSError:
            pass
    return found

with sync_playwright() as p:
    b = p.webkit.launch()
    pg = b.new_page()
    pg.goto("data:text/html,<p id=x>probe</p>")
    assert pg.locator("#x").text_content() == "probe"
    w = workers()
    for pid, lim in w.items():
        print(f"WPEWebProcess pid {pid}: {' | '.join(lim)}")
    b.close()

if not w:
    print("FAIL no WPEWebProcess worker observed")
    sys.exit(1)
bad = [pid for pid, lim in w.items() if lim[1:3] != ["0", "0"]]
if bad:
    print(f"FAIL core limit not 0 0 for {bad}")
    sys.exit(1)
print(f"webkit core limit: ok ({len(w)} worker(s), core 0 0)")
