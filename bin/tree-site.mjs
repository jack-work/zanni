#!/usr/bin/env node
import { chmodSync, cpSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const LIVING_SPAN = 110;

const yearOf = (date) => {
  const m = /(\d{4})/.exec(date ?? "");
  return m ? Number(m[1]) : null;
};

const event = (e) => (e && (e.date || e.place) ? { date: e.date ?? null, year: yearOf(e.date), place: e.place ?? null } : null);

const blank = (s) => s == null || /^[\s?]*$/.test(s);

export function readFamily(doc) {
  const people = new Map();
  for (const p of doc.people ?? []) {
    if (people.has(p.id)) throw new Error(`two people share the id ${p.id}`);
    people.set(p.id, {
      id: p.id,
      name: blank(p.name) ? null : p.name.replace(/^\?\s+|\s+\?$/g, ""),
      given: blank(p.given) ? null : p.given,
      stated: typeof p.living === "boolean" ? p.living : null,
      birth: event(p.born),
      death: event(p.died),
      unions: [],
      parents: null,
    });
  }
  const person = (id, where) => {
    if (!people.has(id)) throw new Error(`${where} names an unknown person: ${id}`);
    return people.get(id);
  };
  const unions = (doc.unions ?? []).map((u) => {
    const union = { id: u.id, partners: (u.partners ?? []).map((id) => person(id, `union ${u.id}`)), children: (u.children ?? []).map((id) => person(id, `union ${u.id}`)) };
    for (const p of union.partners) p.unions.push(union);
    for (const c of union.children) {
      if (c.parents) throw new Error(`${c.id} is a child of two unions`);
      c.parents = union;
    }
    return union;
  });
  return { people, unions };
}

const partnersOf = (p) => p.unions.flatMap((u) => u.partners.filter((q) => q !== p));
const parentsOf = (p) => p.parents?.partners ?? [];
const childrenOf = (p) => p.unions.flatMap((u) => u.children);

export function markLiving(people, asOf) {
  const old = (p) => [p.birth?.year, p.death?.year].some((y) => y != null && asOf - y > LIVING_SPAN);
  const gone = new Set();
  const climb = (p) => {
    for (const q of parentsOf(p)) if (!gone.has(q)) { gone.add(q); climb(q); }
  };
  for (const p of people.values()) {
    if (p.stated === false || p.death || old(p)) gone.add(p);
    if (old(p)) climb(p);
  }
  for (const p of people.values()) p.living = p.stated === true ? true : !gone.has(p);
}

function founder(people) {
  const tops = [...people.values()].filter((p) => !p.parents && p.unions.some((u) => u.children.length && u.partners.every((q) => !q.parents)));
  if (tops.length === 0) throw new Error("no founder: every union with children has a partner with parents");
  const count = (p, seen = new Set()) => {
    for (const c of childrenOf(p)) if (!seen.has(c)) { seen.add(c); count(c, seen); }
    return seen.size;
  };
  return tops.sort((a, b) => count(b) - count(a))[0];
}

function placeGenerations(head) {
  head.gen = 1;
  const queue = [head];
  while (queue.length) {
    const p = queue.shift();
    for (const q of partnersOf(p)) if (q.gen == null) { q.gen = p.gen; queue.push(q); }
    for (const c of childrenOf(p)) if (c.gen == null) { c.gen = p.gen + 1; queue.push(c); }
  }
}

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const ORDINAL = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"];
const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

const island = (data) => JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const shown = (p) => (p.name ? esc(p.name) : `<span class="kin-unknown">not recorded</span>`);

function siblingsOf(p) {
  const full = p.parents ? p.parents.children.filter((c) => c !== p) : [];
  const half = [];
  for (const par of parentsOf(p)) for (const u of par.unions) if (u !== p.parents) for (const c of u.children) if (!half.includes(c)) half.push(c);
  return { full, half };
}

function birthOrder(p) {
  if (!p.parents) return null;
  return { n: p.parents.children.indexOf(p) + 1, of: p.parents.children.length };
}

const ids = new WeakMap();
const sid = (p) => ids.get(p);

function lifeSpan(p) {
  const born = p.birth?.year;
  const died = p.death?.year;
  if (born != null && died != null) return `${born} to ${died}`;
  if (born != null) return `b. ${born}`;
  if (died != null) return `d. ${died}`;
  return "";
}

export function graphOf(head, people, detail) {
  const blood = new Set();
  const climb = (p) => {
    blood.add(p);
    for (const c of childrenOf(p)) if (!blood.has(c)) climb(c);
  };
  climb(head);
  const nodes = [];
  const edges = [];
  const cells = [];
  const drawn = new Set();
  const joined = new Set();
  const draw = (p) => {
    if (drawn.has(p)) return false;
    drawn.add(p);
    nodes.push({ id: sid(p), kind: blood.has(p) ? "kin" : "spouse", label: p.name ?? "Name not recorded", sub: detail(p) ? lifeSpan(p) : "", tone: p === head ? "founder" : p.name ? "" : "unknown" });
    return true;
  };
  const place = (p, parent) => {
    draw(p);
    const spouses = p.unions.flatMap((u) => u.partners.filter((q) => q !== p && !blood.has(q) && draw(q)));
    cells.push({ id: `c-${sid(p)}`, parent, top: [], main: [sid(p), ...spouses.map(sid)], anchor: sid(p) });
    const parenting = p.unions.filter((u) => u.children.length > 0);
    for (const u of p.unions) {
      if (joined.has(u)) continue;
      joined.add(u);
      const [a, b] = u.partners;
      if (a && b) edges.push({ a: sid(a), b: sid(b), kind: "union", label: "" });
      const other = u.partners.find((q) => q !== p);
      const from = parenting.length > 1 && other ? other : p;
      for (const c of u.children) edges.push({ a: sid(from), b: sid(c), kind: "child", label: "" });
    }
    for (const u of parenting) for (const c of u.children) if (!drawn.has(c)) place(c, `c-${sid(p)}`);
  };
  place(head, undefined);
  if (nodes.length !== people.size) throw new Error(`the tree draws ${nodes.length} of ${people.size} people`);
  return { nodes, edges, cells };
}

function link(p, cls = "kin-name") {
  return `<a class="${cls}" href="#${sid(p)}" id="t-${sid(p)}">${shown(p)}</a>`;
}

function renderPerson(p, n, drawn) {
  drawn.add(p);
  const spouses = p.unions.map((u) => u.partners.find((q) => q !== p)).filter(Boolean);
  for (const q of spouses) drawn.add(q);
  const head = `<div class="kin-row" data-gen="${p.gen}">${n != null ? `<span class="kin-ord" aria-hidden="true">${n}</span>` : ""}${link(p)}${spouses.map((q) => `<span class="kin-m">m. ${link(q, "kin-name kin-spouse")}</span>`).join("")}</div>`;
  const kids = childrenOf(p);
  const branch = kids.length ? `<ul class="branch">${p.unions.flatMap((u) => u.children.map((c, i) => `<li class="kin">${renderPerson(c, i + 1, drawn)}</li>`)).join("")}</ul>` : "";
  return `${head}${branch}`;
}

function kinList(label, list) {
  if (list.length === 0) return "";
  return `<div class="card-kin"><dt>${label}</dt><dd><ul>${list.map((q) => `<li><a href="#${sid(q)}">${shown(q)}</a></li>`).join("")}</ul></dd></div>`;
}

function renderCard(p, detail) {
  const order = birthOrder(p);
  const lead = [`Generation ${ROMAN[p.gen] ?? p.gen}`];
  if (order && order.of > 1) lead.push(`${ORDINAL[order.n] ?? `no. ${order.n}`} of ${COUNT[order.of] ?? order.of} children`);
  else if (order) lead.push("only child");
  const facts = [];
  if (detail(p)) {
    for (const [label, f] of [["Born", p.birth], ["Died", p.death]]) {
      if (f) facts.push(`<div class="card-fact"><dt>${label}</dt><dd>${esc([f.date, f.place].filter(Boolean).join(", "))}</dd></div>`);
    }
  }
  const name = p.name ? esc(p.name) : `<span class="kin-unknown">Name not recorded</span>`;
  const partial = p.name && !p.given ? `<p class="card-note">Given name not recorded.</p>` : "";
  const { full, half } = siblingsOf(p);
  return `<article class="card" id="${sid(p)}" aria-labelledby="h-${sid(p)}" tabindex="-1">` +
    `<a class="card-close" href="#t-${sid(p)}" aria-label="Back to the tree">&#x2715;</a>` +
    `<p class="card-lead">${lead.join(" &middot; ")}</p>` +
    `<h2 id="h-${sid(p)}">${name}</h2>${partial}` +
    (facts.length ? `<dl class="card-facts">${facts.join("")}</dl>` : "") +
    `<dl class="card-family">${kinList("Married", partnersOf(p))}${kinList("Parents", parentsOf(p))}${kinList("Children", childrenOf(p))}${kinList("Brothers and sisters", full)}${kinList("Half brothers and sisters", half)}</dl>` +
    `<a class="card-find" href="#t-${sid(p)}">Show in the tree</a>` +
    `</article>`;
}

export function renderSite(doc, { asOf, livingDetail = false, title = null } = {}) {
  if (!Number.isInteger(asOf)) throw new Error("asOf must be a year");
  const { people } = readFamily(doc);
  markLiving(people, asOf);
  const head = founder(people);
  placeGenerations(head);
  const missing = [...people.values()].filter((p) => p.gen == null);
  if (missing.length) throw new Error(`people outside the founder's tree: ${missing.map((p) => p.id).join(", ")}`);
  const order = [...people.values()].sort((a, b) => a.gen - b.gen);
  order.forEach((p, i) => ids.set(p, `k${i + 1}`));
  const detail = (p) => livingDetail || !p.living;
  const drawn = new Set();
  const top = renderPerson(head, null, drawn);
  const depth = Math.max(...order.map((p) => p.gen));
  const surname = head.name && head.given && head.name.startsWith(head.given) ? head.name.slice(head.given.length).trim() : null;
  const family = title ?? (surname || head.name || "Family tree");
  const graph = graphOf(head, people, detail);
  const gens = Array.from({ length: depth }, (_, i) => `<li data-gen="${i + 1}">${ROMAN[i + 1] ?? i + 1}</li>`).join("");
  const span = COUNT[depth] ? COUNT[depth][0].toUpperCase() + COUNT[depth].slice(1) : String(depth);
  const body =
    `<div id="tree-root" class="ord tree">` +
    `<header class="ord-bar"><span class="ord-mark">tree</span><h1 class="ord-h1">${esc(family)}</h1></header>` +
    `<main class="ord-main tree-main">` +
    `<p class="tree-lede">${span} generations from ${head.name ? esc(head.name) : "an unnamed founder"}. Select a name to see their parents, spouse and children.</p>` +
    `<div class="tree-canvas" id="tree-canvas"></div>` +
    `<script type="application/json" id="tree-data">${island({ label: family, founder: sid(head), ...graph })}</script>` +
    `<div class="tree-scroll"><ol class="tree-gens" aria-hidden="true">${gens}</ol>` +
    `<ul class="branch branch-top"><li class="kin">${top}</li></ul></div>` +
    `<div class="cards">${order.map((p) => renderCard(p, detail)).join("")}</div>` +
    `</main></div>`;
  return { body, title: family, graph, ids: new Map(order.map((p) => [p.id, sid(p)])) };
}

export function strayFiles(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const n of readdirSync(dir)) {
      const r = rel ? `${rel}/${n}` : n;
      if (statSync(join(dir, n)).isDirectory()) walk(join(dir, n), r);
      else if (r !== "index.html" && !/^assets\/[^/]+\.(js|css|woff2)$/.test(r)) out.push(r);
    }
  };
  walk(root, "");
  return out;
}

function writable(dir) {
  chmodSync(dir, 0o755);
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) writable(p);
    else chmodSync(p, 0o644);
  }
}

function main() {
  const { values } = parseArgs({
    options: {
      template: { type: "string" },
      data: { type: "string" },
      out: { type: "string" },
      "as-of": { type: "string" },
      "living-detail": { type: "string", default: "drop" },
      noindex: { type: "string", default: "on" },
      title: { type: "string" },
    },
  });
  for (const k of ["template", "data", "out", "as-of"]) if (!values[k]) throw new Error(`--${k} is required`);
  if (!["drop", "keep"].includes(values["living-detail"])) throw new Error("--living-detail is drop or keep");
  if (!["on", "off"].includes(values.noindex)) throw new Error("--noindex is on or off");
  const doc = JSON.parse(readFileSync(values.data, "utf8"));
  const site = renderSite(doc, { asOf: Number(values["as-of"]), livingDetail: values["living-detail"] === "keep", title: values.title ?? null });
  mkdirSync(values.out, { recursive: true });
  cpSync(values.template, values.out, { recursive: true });
  writable(values.out);
  let html = readFileSync(join(values.template, "index.html"), "utf8");
  if (!html.includes(`<div id="tree-root"></div>`)) throw new Error("the template has no <div id=\"tree-root\"></div>");
  html = html.replace(`<div id="tree-root"></div>`, () => site.body).replace(/<title>[^<]*<\/title>/, () => `<title>${esc(site.title)}</title>`);
  if (values.noindex === "on") html = html.replace('<meta charset="utf-8">', (m) => `${m}\n<meta name="robots" content="noindex, nofollow">`);
  writeFileSync(join(values.out, "index.html"), html);
  const stray = strayFiles(values.out);
  if (stray.length) throw new Error(`the site root may hold only index.html and assets/*.{js,css,woff2}; found ${stray.join(", ")}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
