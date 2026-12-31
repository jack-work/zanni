import argparse
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import api
import page
from way import chain

args = argparse.ArgumentParser(prog="fig-rows", description="Every row of fig's functional test, against the chain that $CHAIN names.")
args.add_argument("--half", choices=["api", "page"])
args.add_argument("--at", choices=list(page.SETUPS))
args.add_argument("--only", default="", help="the rows whose name fits; the rows that sign in run always")
args.add_argument("--out", default="/tmp")
given = args.parse_args()


class Say:
    def __init__(self):
        self.told = []

    def __call__(self, where, name, ok, why, took, red=None, at=None):
        word = "ok" if ok else "FAIL"
        if red and (ok or at is None or red["at"] in at):
            word, ok, why = ("FAIL", False, f"it holds now, take its mark away: {red['why']}") if ok else ("known", True, red["why"])
        self.told.append((where, name, ok, why))
        print(f"{word:5} {where:5}  {name}  ({took:.1f} s)" + ("" if word == "ok" else f"\n      {why}"), flush=True)


def load(name):
    return json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), name)))


def wanted(rows, key):
    return [r for r in rows if re.search(given.only, r[key]) or r.get("state") or r.get("keep")]


def cells(rows):
    kept = [{**r, "answers": {w: a for w, a in r["answers"].items() if re.search(given.only, f"{r['what']}: {w}") or (w == "owner" and r.get("keep"))}} for r in rows]
    return [r for r in kept if r["answers"]]


say, begun = Say(), time.time()
names = {"store": chain["store"], "fig": chain["fig"], "login": chain["login"]}
if given.half != "page":
    book = load("api.json")
    try:
        callers = api.Callers()
    except Exception as e:
        sys.exit(f"FAIL  nobody can sign in: {type(e).__name__}: {e}")
    api.table(callers, cells(book["table"]), names, say)
    api.talk(callers, wanted(book["talk"], "what"), names, say)
if given.half != "api":
    page.walk(wanted(load("page.json"), "name"), names, say, given.out, given.at)
bad = [t for t in say.told if not t[2]]
with open(given.out + "/rows.json", "w") as f:
    json.dump([{"at": at, "row": name, "ok": ok} for at, name, ok, _ in say.told], f, indent=1)
print(f"{len(say.told) - len(bad)} of {len(say.told)} rows hold, {time.time() - begun:.0f} s")
for where, name, _, _ in bad:
    print(f"FAIL  {where}  {name}")
sys.exit(bool(bad))
