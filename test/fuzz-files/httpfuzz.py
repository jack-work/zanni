import http.client
import json
import os
import random
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))

import server

ALPHABET = ["a", "b", "/", "/", "//", ".", "..", "%2e", "%2f", "%5c", "%00", "%ff", "%c0%af", "%e2%80%ae", "%23", "%3f", "%25", "?", "#", "\\", "~", " ", "%20", "+", "é", "日", "\U0001F600", ":", "@", ";", "=", "&"]

FIXED = [
    ("GET", "/%00", {}),
    ("GET", "/%ff", {}),
    ("GET", "/%c0%af", {}),
    ("GET", "/..%2f..%2f", {}),
    ("GET", "/%2e%2e/", {}),
    ("GET", "//", {}),
    ("GET", "///hostile//", {}),
    ("GET", "/hostile/./", {}),
    ("GET", "/hostile/../", {}),
    ("GET", "/\\", {}),
    ("GET", "/%5c", {}),
    ("GET", "/" + "a" * 70000 + "/", {}),
    ("GET", "/" + "a/" * 5000, {}),
    ("GET", "/" + "%e2%80%ae" * 2000 + "/", {}),
    ("GET", "/hostile%2Fdirs/", {}),
    ("GET", "/?x=" + "y" * 100000, {}),
    ("GET", "/_files/view", {}),
    ("GET", "/_files/view?uri=", {}),
    ("GET", "/_files/view?uri=%ff", {}),
    ("GET", "/_files/view?uri=http://evil/x.mp4", {}),
    ("GET", "/_files/view?uri=//evil/x.mp4", {}),
    ("GET", "/_files/view?uri=/../etc/passwd", {}),
    ("GET", "/_files/view?uri=/media/talk.mp4", {}),
    ("GET", "/_files/view?uri=/media/talk.mp4&uri=/media/song.mp3", {}),
    ("GET", "/_files/view?uri=" + "a" * 100000, {}),
    ("GET", "/_files/view?uri=/media/%00.mp4", {}),
    ("GET", "/_files/authz", {}),
    ("GET", "/_files/authz", {"X-Forwarded-Uri": "/media/talk.mp4", "X-Forwarded-Method": "GET"}),
    ("GET", "/_files/authz", {"X-Forwarded-Uri": "%ff", "X-Forwarded-Method": "GET"}),
    ("GET", "/_files/authz", {"X-Forwarded-Uri": "?" * 5000, "X-Forwarded-Method": "GET"}),
    ("GET", "/_files/authz", {"X-Forwarded-Uri": "/media/talk.mp4?download=1&download", "X-Forwarded-Method": "HEAD", "Sec-Fetch-Dest": "document"}),
    ("GET", "/_files/authz-media", {"X-Forwarded-Uri": "/_media/x", "X-Forwarded-Method": "GET"}),
    ("GET", "/healthz", {}),
    ("POST", "/", {}),
    ("PUT", "/hostile/", {}),
    ("DELETE", "/hostile/", {}),
    ("OPTIONS", "/", {}),
    ("HEAD", "/", {}),
    ("GET", "/", {"Cookie": "zanni-scheme=\"><script>alert(1)</script>"}),
    ("GET", "/", {"Cookie": "zanni-scheme=" + "d" * 8000}),
    ("GET", "/", {"Cookie": "zanni-scheme=dark; zanni-scheme=light"}),
    ("GET", "/", {"Remote-Groups": ",".join("g%d" % i for i in range(5000)) + ",files-admin"}),
    ("GET", "/", {"Remote-User": " "}),
    ("GET", "/", {"Remote-User": "x" * 20000}),
    ("GET", "/hostile/", {"Remote-Client": "nobody"}),
]


def random_paths(seed, n):
    rng = random.Random(seed)
    for _ in range(n):
        yield "/" + "".join(rng.choice(ALPHABET) for _ in range(rng.randint(1, 14)))


def send(port, method, path, headers):
    import socket
    raw = path.encode("utf-8", "surrogateescape")
    lines = [method.encode() + b" " + raw + b" HTTP/1.1", b"Host: 127.0.0.1", b"Connection: close"]
    for k, v in headers.items():
        lines.append(k.encode() + b": " + v.encode("utf-8", "surrogateescape"))
    try:
        s = socket.create_connection(("127.0.0.1", port), timeout=20)
        s.sendall(b"\r\n".join(lines) + b"\r\n\r\n")
        data = b""
        while len(data) < 400000:
            chunk = s.recv(65536)
            if not chunk:
                break
            data += chunk
        s.close()
        head, _, body = data.partition(b"\r\n\r\n")
        status = int(head.split(b" ", 2)[1])
        return status, {}, body.decode("utf-8", "replace")
    except Exception as e:
        return None, {}, "%s: %s" % (type(e).__name__, e)


def main():
    template = server.build_template(ROOT, server.scratch("built.html"))
    srv, lister = server.start(template, bulk_count=200)
    port = int(srv.effective_port)
    anomalies = []

    def record(method, path, headers, status, body, why):
        anomalies.append({"method": method, "path": path[:120], "headers": {k: v[:60] for k, v in headers.items()}, "status": status, "why": why, "body": body[:160]})

    cases = list(FIXED) + [("GET", p, {}) for p in random_paths(7, 1500)]
    t0 = time.time()
    for method, path, headers in cases:
        status, rh, body = send(port, method, path, headers)
        if status is None:
            record(method, path, headers, status, body, "transport")
        elif status >= 500 and status != 502:
            record(method, path, headers, status, body, "5xx")
        elif "Traceback" in body or "werkzeug" in body.lower():
            record(method, path, headers, status, body, "leak")
        elif "<script>alert" in body:
            record(method, path, headers, status, body, "reflected")
    health = send(port, "GET", "/healthz", {})[0]
    result = {"cases": len(cases), "seconds": round(time.time() - t0, 1), "health_after": health, "anomalies": anomalies}
    out = sys.argv[1] if len(sys.argv) > 1 else server.scratch("http.json")
    json.dump(result, open(out, "w"), indent=1)
    print(json.dumps({k: v for k, v in result.items() if k != "anomalies"}), len(anomalies), "anomalies")
    for a in anomalies[:30]:
        print(a["why"], a["status"], a["method"], a["path"][:70], a["headers"], a["body"][:80].replace("\n", " "))
    return 1 if anomalies else 0


if __name__ == "__main__":
    sys.exit(main())
