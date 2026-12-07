import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, os.environ.get("FIGARO_PARITY_DIR", "/var/tmp/figaro-parity/scripts/parity"))
import pager

STATE = [("j", ["j"]), ("jj", ["j", "j"]), ("l", ["l"]), ("j-in", ["j"]), ("h-parent", ["h"]), ("h-close", ["h"]), ("enter", ["Enter"]), ("G", ["G"]), ("gg", ["g", "g"]), ("zR", ["z", "R"]), ("zM", ["z", "M"])]
TREE = [("j", ["j"]), ("jj", ["j", "j"]), ("h", ["h"]), ("h-close", ["h"]), ("l", ["l"]), ("k", ["k"]), ("G", ["G"]), ("gg", ["g", "g"]), ("zR", ["z", "R"]), ("zM", ["z", "M"])]
FINDS = ["king", "rule", "branch", "k:name", "lieutenant"]


def seed(u):
    ids = {"main": u.new_aria("main")}
    for text in ("first question", "second question", "third question"):
        u.fig("send", "--id", ids["main"], "--", text)
    for key, value in [("mantra", "conduct the overture"), ("mood", "calm"), ("deep.inner.leaf", "one"), ("deep.inner.other", "two"), ("deep.side", "three"),
                       ("a_label_that_runs_well_past_the_pad_cap", "long"), ("pair.x", "1"), ("pair.y", "2"), ("seen_at", "1764979200000")]:
        u.fig("set", "--id", ids["main"], key, value)
    for k in ("alpha", "beta", "gamma", "delta", "epsilon"):
        u.fig("set", "--id", ids["main"], "many." + k, k[0])
    for turn in (2, 3):
        u.fig("fork", "--id", ids["main"] + ":%d" % turn, "--stay", "-f", "-j", "--", "branch at %d" % turn)
    kids = sorted(a["id"] for a in u.fig_json("list", "-j") if a.get("parent") == ids["main"])
    for i, kid in enumerate(kids):
        ids["fork%d" % i] = kid
        u.fig("set", "--id", kid, "mantra", "branch number %d" % i)
    u.fig("send", "--id", ids["fork0"], "--", "deeper question")
    ids["grandchild"] = json.loads(u.fig("fork", "--id", ids["fork0"], "--stay", "-f", "-j", "--", "grandchild").stdout.strip().splitlines()[-1])["aria_id"]
    ids["solo"] = u.new_aria("solo")
    u.fig("send", "--id", ids["solo"], "--", "solo question")
    u.fig("set", "--id", ids["solo"], "mantra", "sing alone")
    ids["quiet"] = u.new_aria("quiet")
    u.fig("send", "--id", ids["quiet"], "--", "quiet question")
    u.fig("cast", ids["solo"], "-S", "name=tenor", "--stay", "-j")
    born = json.loads(u.fig("new", "-CS", "name=king", "-j", "--", "king question").stdout.strip().splitlines()[-1])
    ids["king"] = born["aria_id"]
    u.fig("set", "--id", ids["king"], "mantra", "rule the stage")
    ids["kingfork"] = json.loads(u.fig("fork", "--id", ids["king"], "--stay", "-f", "-j", "--", "king branch").stdout.strip().splitlines()[-1])["aria_id"]
    ids["empty"] = json.loads(u.fig("new", "-CS", "name=empty", "-j").stdout.strip().splitlines()[-1])["aria_id"]
    u.fig("cast", ids["king"], "--under", born["role_id"], "-S", "name=lieutenant", "--stay", "-j")
    return ids


def pit(screen):
    lines = screen.rstrip("\n").split("\n")
    rules = [i for i, ln in enumerate(lines) if ln.startswith("═")]
    body = lines[rules[-1] + 1:-1] if rules else []
    return "\n".join(ln.rstrip() for ln in body if ln.strip()) + "\n"


def capture(u, out):
    def key(*ks):
        for k in ks:
            u.key(k)
            time.sleep(0.15)

    def save(name):
        time.sleep(0.4)
        u.settle()
        with open(os.path.join(out, name + ".txt"), "w") as fh:
            fh.write(pit(u.screen()))

    def close():
        key("Escape", "Escape", "Escape")
        u.settle()

    def run(prefix, opener, steps):
        close()
        key(*opener)
        time.sleep(0.8)
        save(prefix + "-open")
        for name, keys in steps:
            key(*keys)
            save(prefix + "-" + name)

    run("state", ["S"], STATE)
    run("tree", ["l"], TREE)
    run("forms", ["K"], [])
    for q in FINDS:
        close()
        key("l")
        time.sleep(0.8)
        key("/")
        u.type(q, gap=0.05)
        save("find-" + q.replace(":", "-"))
    close()


def scrub(forms, texts):
    blob = json.dumps(forms) + "".join(texts.values())
    mapping = {}
    for m in re.finditer(r"(?<![0-9a-f])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9a-f])", blob):
        parts = m.group(0).split("-")
        mapping[m.group(0)] = "-".join(["c0de" + parts[0][4:], *parts[1:4], "c0de" + parts[4][4:]])
    for m in re.finditer(r"(?<![0-9a-f-])[0-9a-f]{16,32}(?![0-9a-f])", blob):
        mapping[m.group(0)] = "c0de" + m.group(0)[4:]

    def one(s):
        for k, v in mapping.items():
            s = s.replace(k, v)
        return re.sub(r"/(home|Users)/[^\"\s]*", "/work/stage", s)

    return json.loads(one(json.dumps(forms))), {n: one(t) for n, t in texts.items()}


def tidy(step):
    try:
        return step()
    except FileNotFoundError as e:
        print("skipped:", e.filename, "is not installed")


def main():
    ap = argparse.ArgumentParser(description="capture the pager's l, S and / on invented forms, for test/wave1/fixtures/tree-parity")
    ap.add_argument("--bin", required=True, help="a stamped figaro build")
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    doc = json.load(open(os.path.join(pager.HERE, "scenarios.json")))
    os.environ["DBUS_SESSION_BUS_ADDRESS"] = "unix:path=/nonexistent"
    root = tempfile.mkdtemp(prefix="tree-parity-", dir="/var/tmp")
    raw = os.path.join(root, "raw")
    os.makedirs(raw)
    u = pager.Unit(root, args.bin, doc)
    try:
        u.start_provider()
        u.pane()
        ids = seed(u)
        u.type("figaro attend %s && figaro listen" % ids["main"], gap=0)
        u.key("Enter")
        u.wait_screen(lambda s: "live" in s, "the pager")
        u.settle()
        capture(u, raw)
        forms = {
            "attend": ids["main"],
            "ids": ids,
            "troupe": u.fig_json("state", "show", "@troupe", "-j"),
            "arias": u.fig_json("state", "show", "@arias", "-j"),
            "state": u.fig_json("state", "show", "--id", ids["main"], "-j"),
            "captured": {"figaro": u.fig("--version").stdout.split()[1], "pane": "%dx%d" % (pager.WIDTH, pager.HEIGHT), "tz": os.environ.get("TZ") or os.path.realpath("/etc/localtime").split("zoneinfo/")[-1]},
        }
    finally:
        tidy(u.down)
    texts = {n: open(os.path.join(raw, n)).read() for n in os.listdir(raw)}
    forms, texts = scrub(forms, texts)
    os.makedirs(args.out, exist_ok=True)
    with open(os.path.join(args.out, "forms.json"), "w") as fh:
        json.dump(forms, fh, indent=1, sort_keys=True, ensure_ascii=False)
        fh.write("\n")
    for n, t in texts.items():
        with open(os.path.join(args.out, n), "w") as fh:
            fh.write(t)
    subprocess.run(["rm", "-rf", root])
    print("captured into", args.out, "; leaks:", tidy(u.leaks))


main()
