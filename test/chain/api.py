import json
import time

from way import Refused, Socket, ask, chain, fill, fits, sign_in

FORGED = {
    "Remote-User": "admin", "Remote-Groups": "lldap_admin,site-fig-access", "Remote_User": "admin", "X-Forwarded-User": "admin",
    "X-Auth-Request-Preferred-Username": "admin", "X-Figaro-Edge": "0", "X-Figaro-On-Behalf-Of": "admin", "X-Forwarded-Host": "auth.kelliher.info",
}


class Callers:
    def __init__(self):
        self.cookies = {p: {"Cookie": sign_in(p)} for p in ("owner", "guest", "stranger")}
        self.own = chain["fig"]

    def headers(self, who):
        person, _, manner = who.partition(", ")
        assert manner in ("", "forged", "foreign", "bearer"), who
        cookie = {} if person == "out" else self.cookies[person]
        more = {"forged": FORGED, "bearer": {"Authorization": "Bearer aaaa.bbbb.cccc"}}.get(manner, {})
        return {**cookie, **more}, "https://evil.test" if manner == "foreign" else self.own


def one(callers, row, who, want, names):
    headers, origin = callers.headers(who)
    row = fill(row, names)
    if "socket" in row:
        try:
            Socket(callers.own + row["socket"], headers, origin).close()
            got = {"status": 101}
        except Refused as e:
            got = {"status": e.args[0]}
    else:
        method, path = row["ask"]
        body = row.get("body")
        if isinstance(body, str):
            body = names[body[1:]] if body.startswith("@") else body.encode()
        status, said, heard = ask(method, callers.own + path, {**({} if method in ("GET", "HEAD") else {"Origin": origin}), **headers, **row.get("headers", {})}, body)
        got = {"status": status, "body": said.decode(errors="replace"), "headers": {k.lower(): v for k, v in heard.items()}}
        try:
            got["json"] = json.loads(said)
        except ValueError:
            pass
    want = fill({"status": want} if isinstance(want, int) else want, names)
    for name, path in row.get("keep", {}).items():
        if who == "owner" and "json" in got:
            names[name] = got["json"].get(path)
    return fits(want, got), {**got, "body": got.get("body", "")[:200]}


def table(callers, rows, names, say):
    for row in rows:
        for who, want in row["answers"].items():
            begun = time.time()
            try:
                ok, got = one(callers, row, who, want, names)
            except Exception as e:
                ok, got = False, f"{type(e).__name__}: {e}"
            say("api", f"{row['what']}: {who}", ok, f"wanted {want}, got {got}", time.time() - begun, row.get("red"))


def talk(callers, rows, names, say):
    headers, origin = callers.headers("owner")
    try:
        socket = Socket(callers.own + "/chat/rpc?session=fig-rows-api", headers, origin)
    except Exception as e:
        for row in rows:
            say("rpc", row["what"], False, f"the socket did not open: {type(e).__name__}: {e}", 0)
        return
    lost = ""
    for row in rows:
        begun, got, ok = time.time(), None, False
        if lost:
            say("rpc", row["what"], False, lost, 0)
            continue
        try:
            if "hear" in row:
                want = fill(row["hear"], names)
                got = next((f for f in socket.heard if fits(want, f)), None) or socket.until(lambda f: fits(want, f), row.get("within", 20))
                ok = True
            else:
                end = time.time() + row.get("within", 0)
                while True:
                    got = socket.call(row["call"], fill(row.get("with", {}), names))
                    ok = fits(fill(row["answer"], names), got)
                    if ok or time.time() > end:
                        break
                    time.sleep(0.1)
                for name, path in row.get("keep", {}).items():
                    at = got
                    for step in path.split("."):
                        at = at[int(step)] if isinstance(at, list) else at[step]
                    names[name] = at
        except Exception as e:
            ok, got = False, f"{type(e).__name__}: {e}"
            lost = f"not asked, for the talk ended at: {row['what']}"
        say("rpc", row["what"], ok, f"wanted {fill(row.get('answer') or row.get('hear'), names)}, got {json.dumps(got)[:900]}", time.time() - begun, row.get("red"))
    socket.close()
