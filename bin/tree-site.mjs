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

export const AKA = { names: 20, name: 80, source: 120 };

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september",
  "october", "november", "december"];
const MONTH = `(?:${[...MONTH_NAMES, ...MONTH_NAMES.map((m) => m.slice(0, 3)), "sept"].join("|")})\\.?`;
const EXACT = [
  "(\\d{4})",
  "(\\d{4})-\\d{2}(?:-\\d{2})?",
  `\\d{1,2} ${MONTH},? (\\d{4})`,
  `${MONTH} \\d{1,2},? (\\d{4})`,
  `${MONTH},? (\\d{4})`,
].map((p) => new RegExp(`^(?:${p})$`, "i"));

const exactYear = (date) => {
  const text = (date ?? "").trim();
  for (const re of EXACT) {
    const m = re.exec(text);
    if (m) return Number(m[1]);
  }
  return null;
};

const plain = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const truthy = (v) => (Array.isArray(v) ? v.length > 0 : plain(v) ? Object.keys(v).length > 0 : Boolean(v));
const blankText = (s) => s == null || (typeof s === "string" && /^[\s?]*$/.test(s));

export function shownDead(p, asOf) {
  if (p.living === true) return false;
  if (plain(p.died) && (!blankText(p.died.date) || !blankText(p.died.place))) return true;
  if (truthy(p.died)) return false;
  const date = plain(p.born) ? p.born.date : null;
  if (blankText(date) || typeof date !== "string" || date.includes("?")) return false;
  const y = exactYear(date);
  return y != null && asOf - y > LIVING_SPAN;
}

function spellings(p) {
  if (p.aka == null) return [];
  if (!Array.isArray(p.aka)) throw new Error(`${p.id}'s other spellings are not a list`);
  if (p.aka.length > AKA.names) throw new Error(`${p.id} has more than ${AKA.names} other spellings`);
  const own = blank(p.name) ? null : p.name.replace(/^\?\s+|\s+\?$/g, "").normalize("NFC").trim();
  const seen = new Set();
  const out = [];
  for (const a of p.aka) {
    const keys = a && typeof a === "object" ? Object.keys(a) : [];
    if (keys.length !== 2 || typeof a.name !== "string" || typeof a.source !== "string") {
      throw new Error(`${p.id} has a spelling that is not a name and its source`);
    }
    const name = a.name.normalize("NFC").trim();
    const source = a.source.normalize("NFC").trim();
    if (!name || [...name].length > AKA.name) throw new Error(`${p.id} has a spelling of 1 to ${AKA.name} characters only`);
    if (!source || [...source].length > AKA.source) throw new Error(`${p.id} has a spelling source of 1 to ${AKA.source} characters only`);
    if (name === own || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, source });
  }
  return out;
}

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
      aka: spellings(p),
      record: { living: p.living, born: p.born, died: p.died },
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
  const placed = [head];
  const queue = [head];
  const place = (q, gen) => { if (q.gen == null) { q.gen = gen; placed.push(q); queue.push(q); } };
  const down = () => {
    while (queue.length) {
      const p = queue.shift();
      for (const q of partnersOf(p)) place(q, p.gen);
      for (const c of childrenOf(p)) place(c, p.gen + 1);
    }
  };
  down();
  for (let i = 0; i < placed.length; i++) {
    for (const q of parentsOf(placed[i])) place(q, placed[i].gen - 1);
    down();
  }
  const top = Math.min(...placed.map((p) => p.gen));
  if (top < 1) for (const p of placed) p.gen += 1 - top;
}

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const ORDINAL = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"];
const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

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

const island = (data) => JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const nameOf = (p) => p.name ?? "Name not recorded";

function born(p) {
  if (!p.birth) return "";
  const when = p.birth.year ?? p.birth.date;
  return [when ? "b. " + when : null, p.birth.place].filter(Boolean).join(", ");
}

export function mapOf(head, people, detail) {
  const nodes = [];
  const edges = [];
  const placed = [];
  const put = (p) => {
    if (placed.includes(p)) return;
    placed.push(p);
    for (const q of partnersOf(p)) if (!q.parents && !placed.includes(q)) placed.push(q);
  };
  for (const p of [...people.values()].sort((a, b) => a.gen - b.gen)) put(p);
  for (const p of placed) {
    const kids = childrenOf(p);
    const parents = parentsOf(p);
    const partners = partnersOf(p);
    const relation = p === head ? "Founder" : parents.length ? "Child of " + parents.map(nameOf).join(" and ") : partners.length ? "Married to " + partners.map(nameOf).join(" and ") : kids.length ? "Parent of " + kids.map(nameOf).join(" and ") : "";
    nodes.push({
      id: sid(p),
      gen: p.gen,
      kind: p === head ? "root" : p.parents ? "lead" : "spouse",
      title: nameOf(p),
      mark: p.parents || p === head ? "idle" : "dormant",
      line: (detail(p) && born(p)) || `Generation ${ROMAN[p.gen] ?? p.gen}`,
      summary: relation,
      footer: kids.length && p !== head ? plural(kids.length, "child", "children") : "",
    });
    for (const c of kids) edges.push([sid(p), sid(c)]);
  }
  const couples = [];
  for (const p of people.values()) for (const u of p.unions) if (u.partners[0] === p && u.partners[1]) couples.push([sid(u.partners[0]), sid(u.partners[1])]);
  return { founder: sid(head), nodes, edges, couples };
}

function kinList(label, list) {
  if (list.length === 0) return "";
  return `<div class="card-kin"><dt>${label}</dt><dd><ul>${list.map((q) => `<li><a href="#${sid(q)}">${shown(q)}</a></li>`).join("")}</ul></dd></div>`;
}

function renderCard(p, detail, named) {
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
    (named(p) && p.aka.length
      ? `<dl class="card-aka"><dt>Also known as</dt><dd><ul>${p.aka.map((a) => `<li><span class="card-aka-name">${esc(a.name)}</span> <span class="card-aka-source">${esc(a.source)}</span></li>`).join("")}</ul></dd></dl>`
      : "") +
    `<dl class="card-family">${kinList("Married", partnersOf(p))}${kinList("Parents", parentsOf(p))}${kinList("Children", childrenOf(p))}${kinList("Brothers and sisters", full)}${kinList("Half brothers and sisters", half)}</dl>` +
    `<a class="card-find" href="#t-${sid(p)}">Show in the tree</a>` +
    `</article>`;
}

export function collectionsOf(doc, people) {
  const out = [];
  for (const c of doc.collections ?? []) {
    const chosen = new Set();
    if (c.kind === "branch") {
      const walk = (p) => {
        if (!p || chosen.has(p)) return;
        chosen.add(p);
        for (const q of partnersOf(p)) chosen.add(q);
        for (const k of childrenOf(p)) walk(k);
      };
      walk(people.get(c.root));
    } else for (const id of c.members ?? []) if (people.has(id)) chosen.add(people.get(id));
    if (chosen.size) out.push({ title: String(c.title ?? ""), kind: c.kind, members: [...chosen].map(sid) });
  }
  return out;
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
  const named = (p) => livingDetail || shownDead(p.record, asOf);
  const map = mapOf(head, people, detail);
  const collections = collectionsOf(doc, people);
  const depth = Math.max(...order.map((p) => p.gen));
  const surname = head.name && head.given && head.name.startsWith(head.given) ? head.name.slice(head.given.length).trim() : null;
  const family = title ?? (surname || head.name || "Family tree");
  const span = COUNT[depth] ? COUNT[depth][0].toUpperCase() + COUNT[depth].slice(1) : String(depth);
  const body =
    `<main id="tree-root" class="tree">` +
    `<header class="tree-head"><h1>${esc(family)}</h1><p class="tree-sub">${span} generations from ${head.name ? esc(head.name) : "an unnamed founder"}</p>` +
    `<p class="tree-hint">Select a name to see their parents, spouse and children.</p></header>` +
    `<section class="ordine tree-map" id="tree-map" aria-label="Family tree"></section>` +
    `<script type="application/json" id="tree-data">${island({ title: family, ...map, ...(collections.length ? { collections } : {}) })}</script>` +
    `<div class="cards">${order.map((p) => renderCard(p, detail, named)).join("")}</div>` +
    `</main>`;
  return { body, title: family, map, collections, ids: new Map(order.map((p) => [p.id, sid(p)])) };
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

export const PLACEHOLDER = `<main id="tree-root" data-tree="map"></main>`;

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
      "edit-base": { type: "string" },
      trees: { type: "string" },
    },
  });
  for (const k of ["template", "data", "out", "as-of"]) if (!values[k]) throw new Error(`--${k} is required`);
  if (!["drop", "keep"].includes(values["living-detail"])) throw new Error("--living-detail is drop or keep");
  if (!["on", "off"].includes(values.noindex)) throw new Error("--noindex is on or off");
  const editBase = values["edit-base"];
  if (editBase != null && !/^(\/|https:\/\/[a-z0-9.-]+)$/.test(editBase)) throw new Error("--edit-base is / or an https origin");
  const treeId = values.trees;
  if (treeId != null && !/^[a-z0-9-]{1,40}$/.test(treeId)) throw new Error("--trees is this page's tree id: lowercase letters, digits and hyphens");
  const doc = JSON.parse(readFileSync(values.data, "utf8"));
  const site = renderSite(doc, { asOf: Number(values["as-of"]), livingDetail: values["living-detail"] === "keep", title: values.title ?? null });
  let html = readFileSync(join(values.template, "index.html"), "utf8");
  if (!html.includes(PLACEHOLDER)) throw new Error(`the template has no ${PLACEHOLDER}: it is not a command-map tree page`);
  mkdirSync(values.out, { recursive: true });
  cpSync(values.template, values.out, { recursive: true });
  writable(values.out);
  html = html.replace(PLACEHOLDER, () => site.body).replace(/<title>[^<]*<\/title>/, () => `<title>${esc(site.title)}</title>`);
  if (editBase != null) {
    html = html.replace('<meta charset="utf-8">', (m) => `${m}\n<meta name="tree-edit-base" content="${esc(editBase)}">`);
    html = html.replace("connect-src 'none'", `connect-src ${editBase === "/" ? "'self'" : editBase}`);
  }
  if (treeId != null) {
    html = html.replace('<meta charset="utf-8">', (m) => `${m}\n<meta name="tree-index" content="${treeId}">`);
    html = html.replace(/connect-src ([^;"]+)/, (_, list) => `connect-src ${list === "'none'" ? "'self'" : list.includes("'self'") ? list : `'self' ${list}`}`);
  }
  if (values.noindex === "on") html = html.replace('<meta charset="utf-8">', (m) => `${m}\n<meta name="robots" content="noindex, nofollow">`);
  writeFileSync(join(values.out, "index.html"), html);
  const stray = strayFiles(values.out);
  if (stray.length) throw new Error(`the site root may hold only index.html and assets/*.{js,css,woff2}; found ${stray.join(", ")}`);
}

if (import.meta.url === `file://${globalThis.process?.argv?.[1]}`) main();
