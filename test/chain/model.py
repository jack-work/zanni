import http.server
import json
import re
import sys
import time

MODELS = ("fake-1", "fake-2")


def said(content):
    return content if isinstance(content, str) else " ".join(p.get("text", "") for p in content if isinstance(p, dict))


def pictures(content):
    return 0 if isinstance(content, str) else sum(p.get("type") == "image_url" for p in content if isinstance(p, dict))


class Model(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        body = json.dumps({"object": "list", "data": [{"id": m, "object": "model", "context_length": 100000} for m in MODELS]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        if self.headers.get("Transfer-Encoding", "").lower() != "chunked":
            return self.rfile.read(int(self.headers.get("Content-Length", 0)))
        out = b""
        while size := int(self.rfile.readline().split(b";")[0], 16):
            out += self.rfile.read(size)
            self.rfile.readline()
        self.rfile.readline()
        return out

    def chunk(self, model, delta, finish=None):
        said = {"id": "x", "object": "chat.completion.chunk", "model": model, "choices": [{"index": 0, "delta": delta, "finish_reason": finish}]}
        if finish:
            said["usage"] = {"prompt_tokens": 5, "completion_tokens": 5, "total_tokens": 10}
        self.wfile.write(f"data: {json.dumps(said)}\n\n".encode())
        self.wfile.flush()

    def do_POST(self):
        asked = json.loads(self.body())
        model, messages = asked["model"], asked["messages"]
        users = [m["content"] for m in messages if m["role"] == "user"]
        text = said(users[-1]) if users else ""
        seen = sum(map(pictures, users))
        print(json.dumps({"model": model, "effort": asked.get("reasoning_effort"), "pictures": seen, "last": text[-300:]}), flush=True)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        run = re.search(r"RUN<(.*?)>RUN", text, re.S)
        if run and messages[-1]["role"] != "tool":
            self.chunk(model, {"role": "assistant", "tool_calls": [{"index": 0, "id": "call_1", "type": "function", "function": {"name": "bash", "arguments": json.dumps({"command": run[1]})}}]})
            self.chunk(model, {}, "tool_calls")
        else:
            word = re.findall(r"word-[a-z0-9-]+", text)
            slow = re.search(r"slowly-(\d+)", text)
            for piece in ["The answer ", "of " + model + (", effort " + asked["reasoning_effort"] if asked.get("reasoning_effort") else "") + (f", with {seen} pictures" if seen else "") + " to ", word[-1] if word else "you", ". It has two sentences."]:
                self.chunk(model, {"role": "assistant", "content": piece})
                time.sleep(int(slow[1]) / 4 if slow else 0.02)
            self.chunk(model, {}, "stop")
        self.wfile.write(b"data: [DONE]\n\n")


http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Model).serve_forever()
