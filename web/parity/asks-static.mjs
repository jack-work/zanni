import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../dist-asks");
const port = Number(process.argv[2] ?? 4176);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png" };

createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path === "/asks") return void res.writeHead(308, { location: "/asks/" }).end();
  if (!path.startsWith("/asks/")) return void res.writeHead(404).end();
  const file = normalize(join(root, path.slice("/asks/".length) || "index.html"));
  if (!file.startsWith(root)) return void res.writeHead(404).end();
  try {
    if (!statSync(file).isFile()) throw new Error();
  } catch {
    return void res.writeHead(404).end();
  }
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(port, "127.0.0.1");
