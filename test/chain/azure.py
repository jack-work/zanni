import array
import json
import math
import re
import sys

from aiohttp import WSMsgType, web

HEARD = "Turn left at the bridge."
RATE = 24000


def tone(text, at):
    samples = array.array("h", (int(6000 * math.sin(2 * math.pi * 220 * (at + i) / RATE)) for i in range(len(text) * RATE // 50)))
    return samples.tobytes(), at + len(samples)


def message(path, said):
    return f"Path: {path}\r\nContent-Type: application/json\r\n\r\n{json.dumps(said)}"


def path_of(head):
    return next(line.split(":", 1)[1].strip() for line in head.split("\r\n") if line.lower().startswith("path:"))


def tell(**what):
    print(json.dumps(what), flush=True)


async def speak(request):
    ws, at = web.WebSocketResponse(max_msg_size=0), 0
    await ws.prepare(request)
    async for m in ws:
        if m.type != WSMsgType.TEXT:
            continue
        head, _, body = m.data.partition("\r\n\r\n")
        if path_of(head) == "text.piece" and body:
            tell(way="speak", text=body)
            sound, at = tone(body, at)
            first = b"Path:audio\r\n"
            await ws.send_bytes(len(first).to_bytes(2, "big") + first + sound)
        elif path_of(head) == "text.end":
            await ws.send_str(message("turn.end", {}))
    return ws


async def listen(request):
    language = request.query.get("language", "")
    if not re.fullmatch(r"[a-z]{2,3}-[A-Z]{2}", language):
        tell(way="refused", language=language)
        return web.Response(status=400)
    ws, heard, told = web.WebSocketResponse(max_msg_size=0), 0, 0
    await ws.prepare(request)
    words = HEARD.rstrip(".").lower().split()
    async for m in ws:
        if m.type != WSMsgType.BINARY:
            continue
        sound = m.data[2 + int.from_bytes(m.data[:2], "big") :]
        heard += len(sound)
        ms = heard // 32
        if sound and ms // 200 > told and told < len(words):
            told += 1
            await ws.send_str(message("speech.hypothesis", {"Text": " ".join(words[:told]), "Offset": 0, "Duration": ms * 10000}))
        if not sound:
            tell(way="listen", ms=ms, language=language)
            await ws.send_str(message("speech.phrase", {"RecognitionStatus": "Success", "DisplayText": HEARD, "Offset": 0, "Duration": ms * 10000}))
            await ws.send_str(message("turn.end", {}))
    return ws


async def transcribe(request):
    form = await request.post()
    size = len(form["audio"].file.read())
    tell(way="transcribe", bytes=size, type=form["audio"].content_type)
    return web.json_response({"durationMilliseconds": 1500, "combinedPhrases": [{"text": HEARD}]})


app = web.Application(client_max_size=64 << 20)
app.router.add_get("/u/azure-tts/v1/cognitiveservices/websocket/v2", speak)
app.router.add_get("/u/azure-stt-stream/v1/speech/recognition/conversation/cognitiveservices/v1", listen)
app.router.add_post("/u/azure-stt/v1/speechtotext/transcriptions:transcribe", transcribe)
web.run_app(app, host="127.0.0.1", port=int(sys.argv[1]), print=None)
