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
import zlib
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
    try:
        c.request(method, at.path + ("?" + at.query if at.query else ""), body, {"Accept": "*/*", **(headers or {})})
    except (BrokenPipeError, ConnectionResetError, ssl.SSLError):
        pass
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
            frame = self.ws.recv(timeout=max(0.01, end - time.time()))
            frame = {"sound": len(frame)} if isinstance(frame, bytes) else json.loads(frame)
            self.heard.append(frame)
            if wanted(frame):
                return frame

    def close(self):
        self.ws.close()


def picture(w=640, h=480):
    line = b"".join(bytes((x * 255 // w, 90, 160)) for x in range(w))
    chunk = lambda kind, body: struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    rows = b"".join(b"\0" + line for _ in range(h))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


def paper(words):
    says = f"BT /F1 18 Tf 72 720 Td ({words}) Tj ET".encode()
    parts = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>", b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
             b"<</Length %d>>stream\n%s\nendstream" % (len(says), says), b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
    out, at = b"%PDF-1.4\n", []
    for n, part in enumerate(parts, 1):
        at.append(len(out))
        out += b"%d 0 obj%s endobj\n" % (n, part)
    table = b"".join(b"%010d 00000 n \n" % a for a in at)
    return out + b"xref\n0 6\n0000000000 65535 f \n" + table + b"trailer<</Size 6/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % len(out)


FILES = {"@png": picture(), "@pdf": paper("The bridge is closed on Monday"), "@text": b"only words", "@webm": b"\x1a\x45\xdf\xa3 a stand-in for a recording", "@nothing": b"", "@big": b"x" * (11 << 20)}


def fits(want, got):
    if isinstance(want, dict):
        return isinstance(got, dict) and all(k in got and fits(v, got[k]) for k, v in want.items())
    if isinstance(want, list):
        return isinstance(got, list) and all(any(fits(w, g) for g in got) for w in want)
    if isinstance(want, str) and want.startswith("~"):
        return re.search(want[1:], got if isinstance(got, str) else json.dumps(got), re.S) is not None
    return want == got


def reach(path, got):
    for step in path.split("."):
        got = got[int(step)] if isinstance(got, list) else got[step]
    return got


def fill(value, names):
    if isinstance(value, dict):
        return {fill(k, names): fill(v, names) for k, v in value.items()}
    if isinstance(value, list):
        return [fill(v, names) for v in value]
    if not isinstance(value, str):
        return value
    whole = re.fullmatch(r"\{(\w+)\}", value)
    if whole and whole[1] in names:
        return names[whole[1]]
    return re.sub(r"\{(\w+)\}", lambda m: str(names[m[1]]) if m[1] in names else m[0], value)
