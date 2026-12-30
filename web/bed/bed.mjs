import http from "node:http";
import { readFile } from "node:fs/promises";
import { join, normalize, extname } from "node:path";
import { acceptSocket } from "./socket.mjs";
import { applyRoot } from "figaro-forms";
import { makeWorld } from "./world.mjs";
const TYPE = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
export async function startBed({ dir, port = 5392, mute = true, rtt = 150, work = 1, writable = () => false }) {
  const world = makeWorld(), version = new Map(), seen = { calls: 0, asked: new Set(), read: new Set(), refused: new Set(), muted: world.mute, last: 0 };
  const server = http.createServer(async (q, r) => {
    const path = normalize(decodeURIComponent(new URL(q.url, "http://x").pathname)).replace(/^(\.\.\/)+/, "");
    try { const b = await readFile(join(dir, path === "/" ? "index.html" : path)); r.writeHead(200, { "content-type": TYPE[extname(path === "/" ? ".html" : path)] ?? (path === "/" ? "text/html" : "application/octet-stream") }).end(b); } catch { r.writeHead(404).end(); }
  });
  const open = new Set();
  server.on("upgrade", (request, socket) => {
    let free = 0;
    const ws = acceptSocket(request, socket, (raw) => {
      const f = JSON.parse(raw), p = f.params ?? {}, id = p.figaro_id, half = rtt / 2;
      seen.calls++; seen.last = Date.now();
      if (f.method === "figaro.follow") seen.asked.add(id);
      if (f.method === "figaro.form") seen.read.add(id);
      if (mute && id === world.mute) return;
      free = Math.max(free, Date.now() + half) + work;
      const root = world.forms.get(id);
      const lost = { error: { code: -32000, message: "figaro: form " + id + " not found" } };
      let out;
      if (f.method === "angelus.hello") out = { result: { version: p.version, capabilities: ["qua.images", "unfollow", "follow.channels"], node: "bed-node", principal: { kind: "user", id: "bed" } } };
      else if (f.method === "figaro.follow") out = root ? { result: { ok: true, figaro_id: id } } : lost;
      else if (f.method === "figaro.unfollow") out = { result: { ok: true } };
      else if (f.method === "figaro.form") out = root ? { result: { snapshot: root, version: version.get(id) ?? 1, incarnation: 1, origin: p.client ?? "" } } : lost;
      else if (f.method === "figaro.set" && root && writable(id)) {
        world.forms.set(id, applyRoot(p.patch, root));
        version.set(id, (version.get(id) ?? 1) + 1);
        out = { result: { ok: true, outcome: "applied", version: version.get(id) } };
        const text = JSON.stringify({ jsonrpc: "2.0", method: "form.delta", params: { schema: 2, figaro_id: id, version: version.get(id), incarnation: 1, patch: p.patch, origin: p.client ?? "", seq: p.seq } });
        setTimeout(() => open.forEach((one) => one.send(text)), rtt);
      }
      else { seen.refused.add(f.method); out = { error: { code: -32020, message: "gateway: " + f.method + " is not allowed" } }; }
      setTimeout(() => ws.send(JSON.stringify({ jsonrpc: "2.0", id: f.id, ...out })), free + half - Date.now());
    });
    open.add(ws);
    socket.on("close", () => open.delete(ws));
  });
  const change = (id, path, set) => {
    let at = world.forms.get(id), patch = { object: { Set: set } };
    for (const k of path) at = at[k];
    Object.assign(at, set);
    for (const k of [...path].reverse()) patch = { object: { Update: { [k]: patch } } };
    version.set(id, (version.get(id) ?? 1) + 1);
    const text = JSON.stringify({ jsonrpc: "2.0", method: "form.delta", params: { schema: 2, figaro_id: id, version: version.get(id), incarnation: 1, patch } });
    for (const ws of open) ws.send(text);
  };
  await new Promise((ok, no) => server.once("error", no).listen(port, "127.0.0.1", ok));
  return { seen, world, change, url: "http://127.0.0.1:" + server.address().port + "/", stop: () => { open.forEach((ws) => ws.close()); server.close(); } };
}
if (process.argv[1] === import.meta.filename) console.log((await startBed({ dir: process.argv[2], mute: process.env.MUTE !== "0" })).url);
