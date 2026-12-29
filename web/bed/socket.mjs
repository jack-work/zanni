import { createHash } from "node:crypto";

const JOINED = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function frameOf(text) {
  const body = Buffer.from(text), n = body.length;
  const head = Buffer.alloc(n < 126 ? 2 : n < 65536 ? 4 : 10);
  head[0] = 0x81;
  head[1] = n < 126 ? n : n < 65536 ? 126 : 127;
  if (head[1] === 126) head.writeUInt16BE(n, 2);
  if (head[1] === 127) head.writeBigUInt64BE(BigInt(n), 2);
  return Buffer.concat([head, body]);
}

export function acceptSocket(request, socket, hear) {
  const accept = createHash("sha1").update(request.headers["sec-websocket-key"] + JOINED).digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  let held = Buffer.alloc(0), said = [];
  socket.on("error", () => socket.destroy());
  socket.on("data", (more) => {
    held = Buffer.concat([held, more]);
    for (;;) {
      if (held.length < 2) return;
      const code = held[0] & 15, last = held[0] & 128, short = held[1] & 127;
      const at = short === 126 ? 4 : short === 127 ? 10 : 2;
      if (held.length < at + 4) return;
      const n = short === 126 ? held.readUInt16BE(2) : short === 127 ? Number(held.readBigUInt64BE(2)) : short;
      if (held.length < at + 4 + n) return;
      const mask = held.subarray(at, at + 4), body = Buffer.from(held.subarray(at + 4, at + 4 + n));
      for (let i = 0; i < n; i++) body[i] ^= mask[i & 3];
      held = held.subarray(at + 4 + n);
      if (code === 8) return socket.end(Buffer.from([0x88, 0]));
      if (code > 2) continue;
      said.push(body);
      if (last) hear(Buffer.concat(said.splice(0)).toString());
    }
  });
  return { send: (text) => socket.writable && socket.write(frameOf(text)), close: () => socket.destroy() };
}
