import os
import sys
import tempfile
import threading

from tree import FakeS3, full_tree

sys.dont_write_bytecode = True
SCRATCH = tempfile.mkdtemp(prefix="fuzz-files-")


def lister_copy():
    import shutil
    import subprocess
    source = os.environ.get("LISTER_SOURCE")
    if not source or not os.path.isdir(os.path.join(source, "lister")):
        sys.exit("set LISTER_SOURCE to a checkout of the files lister repository (the directory holding lister/)")
    work = os.path.join(SCRATCH, "src")
    shutil.copytree(os.path.join(source, "lister"), os.path.join(work, "lister"), ignore=shutil.ignore_patterns("__pycache__"))
    patch = os.environ.get("FUZZ_PATCH")
    if patch:
        subprocess.run(["patch", "-p1", "-s", "-i", os.path.abspath(patch)], cwd=work, check=True)
    return work


LISTER = lister_copy()


def scratch(name):
    return os.path.join(SCRATCH, name)


def start(template, port=0, bulk_count=3000, latency=0.0, page_size=1000, scheme_reader=True):
    os.environ["LISTER_TEMPLATE"] = template
    os.environ["LISTER_ACL_DB"] = scratch("acl.db")
    os.environ.setdefault("LISTER_BUCKETS", "files")
    os.environ["LISTER_ROOT_DOMAIN"] = ""
    os.environ.setdefault("AWS_ACCESS_KEY_ID", "synthetic")
    os.environ.setdefault("AWS_SECRET_ACCESS_KEY", "synthetic")
    os.environ.setdefault("AWS_EC2_METADATA_DISABLED", "true")
    sys.path.insert(0, os.path.join(LISTER, "lister"))
    import lister
    lister.s3 = FakeS3(full_tree(bulk_count), page_size=page_size, latency=latency)
    inner = lister.app.wsgi_app

    def with_identity(environ, start_response):
        environ["HTTP_REMOTE_USER"] = "fuzz"
        environ["HTTP_REMOTE_GROUPS"] = "files-admin"
        return inner(environ, start_response)

    lister.app.wsgi_app = with_identity
    clip = synthetic_clip()

    def object_bytes(name):
        from flask import Response, abort
        if clip is None or not name.endswith((".mp4", ".webm", ".mp3")):
            abort(404)
        return Response(clip, mimetype="video/webm")

    lister.app.add_url_rule("/media/<path:name>", "synthetic_object", object_bytes)
    from waitress import create_server
    server = create_server(lister.app, host="127.0.0.1", port=port, threads=4, ident=None)
    threading.Thread(target=server.run, daemon=True).start()
    return server, lister


def synthetic_clip():
    import shutil
    import subprocess
    if shutil.which("ffmpeg") is None:
        return None
    path = scratch("clip-1920x1080.webm")
    if not os.path.exists(path):
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:s=1920x1080:d=1:r=5", "-c:v", "libvpx", "-b:v", "30k", path], check=True)
    with open(path, "rb") as fh:
        return fh.read()


def build_template(zanni_root, out):
    import subprocess
    src = os.path.join(LISTER, "lister", "template.html.in")
    subprocess.run(["node", os.path.join(zanni_root, "bin", "zanni-inline"), "-c", "boil", "-c", "gesso", "-c", "fontpack", src, "-o", out], check=True)
    return out
