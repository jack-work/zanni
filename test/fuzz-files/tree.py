import random
from datetime import datetime, timedelta, timezone

EPOCH = datetime(2026, 1, 1, tzinfo=timezone.utc)

HOSTILE_NAMES = [
    "plain.txt",
    "a b c.txt",
    "100%.txt",
    "a%20b.txt",
    "hash#tag.txt",
    "what?.txt",
    "plus+sign.txt",
    "amp&amp.txt",
    "<script>alert(1)</script>.txt",
    "quote\"and'apostrophe.txt",
    "back\\slash.txt",
    ".hidden",
    "UPPER.TXT",
    "lower.txt",
    "ünïcödé-ñ.txt",
    "日本語のファイル名.txt",
    "emoji-\U0001F600\U0001F468\u200D\U0001F469\u200D\U0001F467.txt",
    "\u202eevil-rtl.txt",
    "\u05e9\u05dc\u05d5\u05dd.txt",
    "tab\there.txt",
    "x" * 255 + ".txt",
    "y" * 900,
    "word-" * 80 + ".txt",
    "trailing-space .txt",
    "  leading-space.txt",
]


def long_unbroken(n, ch="z"):
    return ch * n


def base_tree():
    keys = {}
    for i, name in enumerate(HOSTILE_NAMES):
        keys["hostile/" + name] = (i * 977 % 5000, i)
    for i, name in enumerate(HOSTILE_NAMES):
        keys["hostile/dirs/" + name + "/inner.txt"] = (10, i)
    keys["sizes/zero"] = (0, 0)
    keys["sizes/one"] = (1, 1)
    keys["sizes/1023"] = (1023, 2)
    keys["sizes/1024"] = (1024, 3)
    keys["sizes/9.99KiB"] = (10221, 4)
    keys["sizes/1MiB-1"] = (1048575, 5)
    keys["sizes/1GiB"] = (1 << 30, 6)
    keys["sizes/1TiB-1"] = ((1 << 40) - 1, 7)
    keys["sizes/1PiB"] = (1 << 50, 8)
    keys["sizes/16EiB"] = (1 << 60, 9)
    keys["markers/"] = (0, 0)
    keys["markers/real.txt"] = (3, 1)
    keys["markers/sub/"] = (0, 0)
    keys["markers/only-marker-dir/"] = (0, 0)
    keys["dupe/Readme.txt"] = (1, 1)
    keys["dupe/readme.txt"] = (2, 2)
    keys["dupe/README.txt"] = (3, 3)
    keys["media/talk.mp4"] = (5_000_000, 1)
    keys["media/song.mp3"] = (4_000_000, 2)
    keys["media/odd name #1?.mp3"] = (4_000_000, 3)
    keys["media/odd%20name.mp4"] = (4_000_000, 4)
    keys["longdir/" + long_unbroken(240) + "/leaf.txt"] = (5, 1)
    keys["longdir/" + long_unbroken(60, "W") + "/leaf.txt"] = (5, 2)
    deep = "/".join("d%02d" % i for i in range(60))
    keys["deep/" + deep + "/bottom.txt"] = (7, 1)
    keys["deep/" + "/".join(long_unbroken(40, chr(97 + i)) for i in range(12)) + "/bottom.txt"] = (7, 2)
    for i in range(12):
        keys["unicode-dirs/" + "\u00e9\u4e2d\U0001F600-%02d" % i + "/f.txt"] = (1, i)
    keys["onlydirs/a/x"] = (1, 1)
    keys["onlydirs/b/x"] = (1, 1)
    keys["onlyfiles/a"] = (1, 1)
    keys["onlyfiles/b"] = (2, 2)
    keys["top.txt"] = (11, 1)
    keys["media/" + "m" * 200 + ".mp3"] = (4_000_000, 5)
    keys["media/clip.webm"] = (60000, 6)
    keys["dots/../up.txt"] = (1, 1)
    keys["dots/./here.txt"] = (1, 2)
    keys["dots/.../three.txt"] = (1, 3)
    keys["dots/ok.txt"] = (1, 4)
    keys["weird//double-slash.txt"] = (1, 1)
    keys["weird/ /space-segment.txt"] = (1, 2)
    keys["weird/visible.txt"] = (1, 3)
    for i in range(2000):
        keys["exact2000/f%04d" % i] = (i, i)
    for i in range(1999):
        keys["exact1999/f%04d" % i] = (i, i)
    for i in range(2001):
        keys["exact2001/f%04d" % i] = (i, i)
    keys["bidi/\u202eabc/def/ghi.txt"] = (1, 1)
    keys["bidi/invoice\u202egpj.exe"] = (1, 2)
    keys["boom-client/x"] = (1, 1)
    keys["boom-conn/x"] = (1, 1)
    keys["boom-timeout/x"] = (1, 1)
    return keys


def bulk(prefix, count, seed=1):
    rng = random.Random(seed)
    keys = {}
    for i in range(count):
        keys["%s/file-%05d-%s.dat" % (prefix, i, "".join(rng.choice("abcdefgh") for _ in range(rng.randint(3, 30))))] = (rng.randint(0, 1 << 30), i)
    return keys


def full_tree(bulk_count=3000):
    keys = base_tree()
    keys.update(bulk("bulk", bulk_count))
    for i in range(1500):
        keys["manydirs/dir-%04d/x" % i] = (1, i)
    for i in range(1200):
        keys["mixed/dir-%04d/x" % i] = (1, i)
        keys["mixed/file-%04d.txt" % i] = (i, i)
    return keys


def stamp(n):
    return EPOCH + timedelta(minutes=n * 37)


class FakeS3:
    def __init__(self, keys, page_size=1000, latency=0.0, missing_dates=()):
        self.keys = dict(sorted(keys.items()))
        self.names = list(self.keys)
        self.page_size = page_size
        self.latency = latency
        self.missing_dates = set(missing_dates)
        self.calls = 0
        self.index = {}

    def list_objects_v2(self, Bucket, Prefix="", Delimiter="/", MaxKeys=1000, ContinuationToken=None):
        import time
        self.calls += 1
        self.raise_for(Prefix)
        if self.latency:
            time.sleep(self.latency)
        entries = self.index.get(Prefix)
        if entries is None:
            entries = []
            seen = set()
            for k in self.names:
                if not k.startswith(Prefix):
                    continue
                rest = k[len(Prefix):]
                if Delimiter in rest:
                    cp = Prefix + rest.split(Delimiter, 1)[0] + Delimiter
                    if cp not in seen:
                        seen.add(cp)
                        entries.append(("cp", cp))
                else:
                    entries.append(("obj", k))
            self.index[Prefix] = entries
        start = int(ContinuationToken) if ContinuationToken else 0
        limit = min(MaxKeys, self.page_size)
        chunk = entries[start:start + limit]
        out = {"CommonPrefixes": [], "Contents": [], "IsTruncated": start + limit < len(entries)}
        for kind, name in chunk:
            if kind == "cp":
                out["CommonPrefixes"].append({"Prefix": name})
            else:
                size, when = self.keys[name]
                item = {"Key": name, "Size": size}
                if name not in self.missing_dates:
                    item["LastModified"] = stamp(when)
                out["Contents"].append(item)
        if out["IsTruncated"]:
            out["NextContinuationToken"] = str(start + limit)
        return out

    def entry_count(self, prefix):
        self.index.pop(prefix, None)
        self.list_objects_v2("files", Prefix=prefix, MaxKeys=1) if not prefix.startswith("boom") else None
        return sum(1 for kind, name in self.index.get(prefix, []) if kind == "cp" or not (name == prefix or name.endswith("/")))

    def raise_for(self, prefix):
        from botocore.exceptions import ClientError, EndpointConnectionError, ReadTimeoutError
        if prefix.startswith("boom-client/"):
            raise ClientError({"Error": {"Code": "SlowDown"}}, "ListObjectsV2")
        if prefix.startswith("boom-conn/"):
            raise EndpointConnectionError(endpoint_url="http://127.0.0.1:3900")
        if prefix.startswith("boom-timeout/"):
            raise ReadTimeoutError(endpoint_url="http://127.0.0.1:3900")

    def head_object(self, Bucket, Key):
        from botocore.exceptions import ClientError
        if Key not in self.keys:
            raise ClientError({"Error": {"Code": "404"}}, "HeadObject")
        return {"ContentType": "video/mp4" if Key.endswith(".mp4") else "audio/mpeg"}
