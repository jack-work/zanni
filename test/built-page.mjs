import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const [rows, name, root, compared] = process.argv.slice(2);
if (!root) throw new Error("usage: built-page.mjs <built-pages.json> <page> <its build> [a build that holds the absent marks]");
const page = JSON.parse(readFileSync(rows, "utf8")).pages[name];
if (!page) throw new Error(`${rows} knows no page ${name}`);

const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const files = walk(root);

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
for (const { text, why } of page.html) if (!html.includes(text)) bad.push(`index.html: ${why}`);
if (!files.some((f) => f.endsWith(".js"))) bad.push("no script was built");

const scripts = (build) => walk(build).filter((f) => f.endsWith(".js")).map((f) => readFileSync(f, "utf8"));
if (page.absent.length && !compared) bad.push("no build to compare the absent marks with");
else for (const { what, marks } of page.absent)
  for (const mark of marks) {
    if (scripts(root).some((js) => js.includes(mark))) bad.push(`the page holds ${what}: ${mark}`);
    if (!scripts(compared).some((js) => js.includes(mark))) bad.push(`${mark} is no mark of ${what} any more: ${compared} does not hold it either`);
  }

const meta = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*\/?>/i.exec(html);
if (!meta) bad.push("index.html: no Content-Security-Policy meta, so the page is unguarded wherever the edge forgets the header");
else {
  const got = Object.fromEntries(meta[1].split(";").map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([k, ...v]) => [k, v.join(" ")]));
  if (JSON.stringify(got) !== JSON.stringify(page.policy)) bad.push(`index.html: the policy is ${meta[1]}, not the strict one`);
  const first = html.search(/<script|<link|<style/i);
  if (first >= 0 && first < meta.index) bad.push("index.html: the policy comes after a script or stylesheet, which it then does not govern");
}

if (bad.length) {
  console.error(bad.join("\n"));
  process.exit(1);
}
console.log(`${name} page: ${files.length} files, every URL relative, the policy as written${page.absent.map((a) => `, no ${a.what}`).join("")}`);
