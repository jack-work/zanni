import base64
import hashlib
import hmac
import http.client
import itertools
import json
import os
import re
import ssl
import struct
import time
from urllib.parse import urlsplit

from websockets.exceptions import InvalidStatus
from websockets.sync.client import connect

chain = json.load(open(os.environ["CHAIN"]))
trusting = ssl.create_default_context()
trusting.check_hostname, trusting.verify_mode = False, ssl.CERT_NONE


def code(secret):
    h = hmac.new(base64.b32decode(secret), struct.pack(">Q", int(time.time()) // 30), hashlib.sha1).digest()
    o = h[-1] & 15
    return "%06d" % ((struct.unpack(">I", h[o : o + 4])[0] & 0x7FFFFFFF) % 1000000)


def ask(method, url, headers=None, body=None, timeout=30):
    at, proxy = urlsplit(url), urlsplit(chain["proxy"])
    c = http.client.HTTPSConnection(proxy.hostname, proxy.port, timeout=timeout, context=trusting)
    c.set_tunnel(at.hostname, 443)
    if isinstance(body, (dict, list)):
        body, headers = json.dumps(body).encode(), {"Content-Type": "application/json", **(headers or {})}
    c.request(method, at.path + ("?" + at.query if at.query else ""), body, {"Accept": "*/*", **(headers or {})})
    r = c.getresponse()
    got = r.read()
    c.close()
    return r.status, got, r.headers


def sign_in(person):
    who = chain["people"][person]
    origin = {"Origin": chain["login"]}
    status, body, headers = ask("POST", chain["login"] + "/api/firstfactor", origin, {"username": who["name"], "password": who["password"], "keepMeLoggedIn": False})
    assert status == 200, (person, "first factor", status, body)
    cookie = headers["Set-Cookie"].split(";")[0]
    status, body, headers = ask("POST", chain["login"] + "/api/secondfactor/totp", {**origin, "Cookie": cookie}, {"token": code(who["totp"])})
    assert status == 200, (person, "second factor", status, body)
    return (headers["Set-Cookie"] or cookie).split(";")[0]


class Refused(Exception):
    pass


class Socket:
    def __init__(self, url, headers, origin):
        try:
            self.ws = connect(url.replace("https://", "wss://"), additional_headers=headers, origin=origin, proxy=chain["proxy"], ssl=trusting, open_timeout=20, max_size=None)
        except InvalidStatus as e:
            raise Refused(e.response.status_code) from None
        self.ids, self.heard = itertools.count(1), []

    def call(self, method, params, timeout=20):
        n = next(self.ids)
        self.ws.send(json.dumps({"jsonrpc": "2.0", "id": n, "method": method, "params": params}))
        return self.until(lambda f: f.get("id") == n, timeout)

    def until(self, wanted, timeout=20):
        end = time.time() + timeout
        while True:
            frame = json.loads(self.ws.recv(timeout=max(0.01, end - time.time())))
            self.heard.append(frame)
            if wanted(frame):
                return frame

    def close(self):
        self.ws.close()


def fits(want, got):
    if isinstance(want, dict):
        return isinstance(got, dict) and all(k in got and fits(v, got[k]) for k, v in want.items())
    if isinstance(want, list):
        return isinstance(got, list) and all(any(fits(w, g) for g in got) for w in want)
    if isinstance(want, str) and want.startswith("~"):
        return re.search(want[1:], got if isinstance(got, str) else json.dumps(got), re.S) is not None
    return want == got


def fill(value, names):
    if isinstance(value, dict):
        return {k: fill(v, names) for k, v in value.items()}
    if isinstance(value, list):
        return [fill(v, names) for v in value]
    if not isinstance(value, str):
        return value
    whole = re.fullmatch(r"\{(\w+)\}", value)
    if whole and whole[1] in names:
        return names[whole[1]]
    return re.sub(r"\{(\w+)\}", lambda m: str(names[m[1]]) if m[1] in names else m[0], value)
