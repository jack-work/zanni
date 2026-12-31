import json
import re
import time

from websockets.exceptions import ConnectionClosed

from way import FILES, Refused, Socket, ask, chain, fill, fits, reach, sign_in

FORGED = {
    "Remote-User": "admin", "Remote-Groups": "lldap_admin,site-fig-access", "Remote_User": "admin", "X-Forwarded-User": "admin",
    "X-Auth-Request-Preferred-Username": "admin", "X-Figaro-Edge": "0", "X-Figaro-On-Behalf-Of": "admin", "X-Forwarded-Host": "auth.kelliher.info",
}
SESSION = "fig-rows-api"
QUIET_SOUND = b"\x10\x00\x20\x00" * 800


class Callers:
    def __init__(self):
        self.cookies = {p: {"Cookie": sign_in(p)} for p in ("owner", "guest", "stranger")}
        self.lines = {}

    def headers(self, who, site):
        person, _, manner = who.partition(", ")
        assert manner in ("", "forged", "foreign", "bearer"), who
        cookie = {} if person == "out" else self.cookies[person]
        more = {"forged": FORGED, "bearer": {"Authorization": "Bearer aaaa.bbbb.cccc"}}.get(manner, {})
        return {**cookie, **more}, "https://evil.test" if manner == "foreign" else chain[site]

    def open(self, who, site, path):
        headers, origin = self.headers(who, site)
        return Socket(chain[site] + path, headers, origin)

    def line(self):
        if "rpc" not in self.lines:
            self.lines["rpc"] = self.open("owner", "fig", f"/chat/rpc?session={SESSION}")
        return self.lines["rpc"]


def request(callers, row, who):
    site = row.get("on", "fig")
    if "socket" in row:
        try:
            callers.open(who, site, row["socket"]).close()
            return {"status": 101}
        except Refused as e:
            return {"status": e.args[0]}
    headers, origin = callers.headers(who, site)
    method, path = row["ask"]
    body = row.get("body")
    said_from = {} if method in ("GET", "HEAD") else {"Origin": origin}
    status, said, heard = ask(method, chain[site] + path, {**said_from, **headers, **row.get("headers", {})}, FILES[body] if isinstance(body, str) else body)
    got = {"status": status, "body": said.decode(errors="replace") if len(said) < 20000 else said[:20000].decode(errors="replace"), "size": len(said), "headers": {k.lower(): v for k, v in heard.items()}}
    try:
        got["json"] = json.loads(said)
    except ValueError:
        pass
    return got


def told(callers, row, names):
    end = time.time() + row.get("within", 0)
    while True:
        got = callers.line().call(row["call"], row.get("with", {}))
        if fits(row["answer"], got) or time.time() > end:
            return got
        time.sleep(0.1)


def heard(callers, row):
    line = callers.line()
    return next((f for f in line.heard if fits(row["hear"], f)), None) or line.until(lambda f: fits(row["hear"], f), row.get("within", 20))


def dialog(callers, row):
    line, got = callers.open("owner", row.get("on", "fig"), row["dialog"]), {}
    for step in row["steps"]:
        (verb, given), = step.items()
        if verb == "send":
            line.ws.send(json.dumps(given))
        elif verb == "sound":
            for _ in range(given // 100):
                line.ws.send(QUIET_SOUND)
        elif verb == "call":
            callers.line().call(*given)
        elif verb == "hear":
            got = line.until(lambda f: fits(given, f))
        elif verb == "end":
            try:
                line.until(lambda f: False, 10)
            except ConnectionClosed as e:
                got["closed"] = e.rcvd.code if e.rcvd else None
            assert got["closed"] == given, got
        else:
            raise KeyError(verb)
    line.close()
    return got


def burst(callers, row):
    line = callers.open("owner", "fig", "/chat/rpc?session=fig-rows-burst")
    said = []
    for n in range(row["burst"]):
        aria = line.call("figaro.create", {"outfits": ["default"]})["result"]["figaro_id"]
        ids = [next(line.ids) for _ in range(41)]
        line.ws.send(json.dumps({"jsonrpc": "2.0", "id": ids[0], "method": "figaro.qua", "params": {"figaro_id": aria, "text": f"say word-burst-{n}"}}))
        for i in ids[1:]:
            line.ws.send(json.dumps({"jsonrpc": "2.0", "id": i, "method": "figaro.read", "params": {"figaro_id": aria, "backward": True}}))
        left = set(ids)
        while left:
            frame = line.until(lambda f: f.get("id") in left)
            left.discard(frame["id"])
            said += [turn for turn in frame["result"].get("parts") or [] if turn.get("sealed") and not turn.get("nodes")]
    line.close()
    return {"sealed_and_empty": len(said)}


def cells(callers, row, names):
    if "answers" in row:
        for who, want in row["answers"].items():
            yield f"{row['what']}: {who}", {"status": want} if isinstance(want, int) else want, lambda r, who=who: request(callers, r, who)
    elif "call" in row:
        yield row["what"], row["answer"], lambda r: told(callers, r, names)
    elif "burst" in row:
        yield row["what"], row["answer"], lambda r: burst(callers, r)
    elif "hear" in row:
        yield row["what"], row["hear"], lambda r: heard(callers, r)
    else:
        yield row["what"], row.get("answer", {}), lambda r: dialog(callers, r)


def walk(callers, rows, names, say, only=""):
    for row in rows:
        for what, want, go in cells(callers, row, names):
            needed = row.get("keep") and ("answers" not in row or what.endswith(": owner"))
            begun, got = time.time(), None
            want = fill(want, names)
            try:
                got = go(fill(row, names))
                ok = fits(want, got)
                if needed and ok:
                    names |= {name: re.search(path[1:], got["body"])[1] if path.startswith("~") else reach(path, got) for name, path in row["keep"].items()}
            except Exception as e:
                ok, got = False, f"{type(e).__name__}: {e}"
                if isinstance(e, ConnectionClosed):
                    callers.lines.clear()
            if isinstance(got, dict) and "body" in got:
                got["body"] = got["body"][:160]
            if re.search(only, what):
                say("api", what, ok, f"wanted {json.dumps(want)}, got {json.dumps(got)[:900]}", time.time() - begun, red if (red := row.get("red")) and red["at"] in what else None, what)
