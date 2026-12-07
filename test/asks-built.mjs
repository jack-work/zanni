import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.argv[2];
if (!root) throw new Error("usage: asks-built.mjs <built asks page>");

const files = [];
const walk = (d) => readdirSync(d).forEach((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : files.push(join(d, n))));
walk(root);

const ABSOLUTE = [
  [/(?:href|src|action|content)\s*=\s*["']?\/(?!\/)/gi, "an attribute pointing at the site root"],
  [/url\(\s*["']?\/(?!\/)/gi, "a CSS url() at the site root"],
  [/(?:fetch|import|EventSource|WebSocket|endpointUrl)\(\s*["'`]\/(?!\/)/g, "a request to the site root"],
  [/(?<![(,]\s*[A-Za-z_$][\w$]*\s*=\s*)["'`]\/(?:assets|rpc|api|asks|_dev|auth)\b/g, "a root path string"],
  [/rel\s*=\s*["']?manifest/gi, "a web manifest"],
  [/\.webmanifest/gi, "a web manifest"],
];

const bad = [];
for (const f of files) {
  if (!/\.(html|js|css|json|webmanifest)$/.test(f)) continue;
  const text = readFileSync(f, "utf8");
  for (const [re, what] of ABSOLUTE)
    for (const m of text.matchAll(re)) bad.push(`${relative(root, f)}: ${what}: ${text.slice(Math.max(0, m.index - 30), m.index + 40).replace(/\s+/g, " ")}`);
  if (f.endsWith(".html")) {
    if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(text)) bad.push(`${relative(root, f)}: an inline script`);
    if (/<style|\sstyle=|\son[a-z]+=/i.test(text)) bad.push(`${relative(root, f)}: an inline style or handler`);
  }
}

const html = readFileSync(join(root, "index.html"), "utf8");
if (!/data-endpoint="rpc"/.test(html)) bad.push("index.html: the endpoint is not rpc, so it does not dial /asks/rpc behind the edge");
if (!files.some((f) => f.endsWith(".js"))) bad.push("no script was built");

if (bad.length) {
  console.error(bad.join("\n"));
  process.exit(1);
}
console.log(`asks page: ${files.length} files, every URL relative`);
