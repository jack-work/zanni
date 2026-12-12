import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

const [builderPath, fixturePath, built, mapPath, templatesPath] = process.argv.slice(2);
if (!templatesPath) throw new Error("usage: tree-site.test.mjs <bin/tree-site.mjs> <fixture.json> <built site> <tree-map.json> <tree-templates.json>");
const { renderSite, strayFiles } = await import(pathToFileURL(builderPath).href);
const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));

let failures = 0;
const check = (name, fn) => {
  try {
    fn();
    console.log(`- ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL ${name}: ${e.message}`);
  }
};

const card = (site, who) => {
  const id = site.ids.get(who);
  assert.ok(id, `no id for ${who}`);
  const m = new RegExp(`<article class="card" id="${id}"[\\s\\S]*?</article>`).exec(site.body);
  assert.ok(m, `no card for ${id}`);
  return m[0];
};

const dropped = renderSite(fixture, { asOf: 2026 });
const kept = renderSite(fixture, { asOf: 2026, livingDetail: true });
const edit = (id, change) => ({ ...fixture, people: fixture.people.map((p) => (p.id === id ? { ...p, ...change } : p)) });

check("a living person's birth date and place are dropped by default", () => {
  assert.doesNotMatch(card(dropped, "hollis"), /1988|Ferncastle/);
});
check("the switch keeps a living person's detail", () => {
  assert.match(card(kept, "hollis"), /1988, Ferncastle/);
});
check("a person born more than 110 years ago keeps dates and places", () => {
  assert.match(card(dropped, "cuthbert"), /~1871, Lower Fennick/);
});
check("a death makes a person deceased", () => {
  assert.match(card(dropped, "odile"), /<dt>Died<\/dt><dd>1950, Saltmarsh<\/dd>/);
});
check("the ancestors of someone born long ago are deceased too", () => {
  const site = renderSite(edit("ambrose", { died: { date: "1999", place: null } }), { asOf: 2026 });
  assert.match(card(site, "ambrose"), /<dt>Died<\/dt><dd>1999<\/dd>/);
  const young = renderSite(edit("cuthbert", { born: { date: "1990", place: null } }), { asOf: 2026 });
  assert.doesNotMatch(card(young, "cuthbert"), /1990/);
});
check("a person the data marks living keeps no detail even when old facts exist", () => {
  assert.doesNotMatch(card(renderSite(edit("cuthbert", { living: true }), { asOf: 2026 }), "cuthbert"), /1871/);
});
check("every person has one card and one box on the map", () => {
  for (const p of fixture.people) {
    const id = dropped.ids.get(p.id);
    assert.equal(dropped.body.split(`id="${id}"`).length - 1, 1, `${p.id} card`);
    assert.equal(dropped.map.nodes.filter((n) => n.id === id).length, 1, `${p.id} box`);
  }
});
check("the data's own ids are not published", () => {
  for (const p of fixture.people) assert.doesNotMatch(dropped.body, new RegExp(`["#]${p.id}["]`), p.id);
});
check("notes and sources are not published", () => {
  const site = renderSite(edit("wren", { notes: "a private note", sources: ["s9"] }), { asOf: 2026 });
  assert.doesNotMatch(site.body, /a private note|s9/);
});
check("an unnamed person reads not recorded, never an empty label or a question mark", () => {
  assert.match(card(dropped, "fitz-child-1"), /Name not recorded/);
  assert.doesNotMatch(dropped.body, />\?<|\? |<dd>\s*<\/dd>|<dd><ul><\/ul><\/dd>/);
});
check("a surname alone says the given name is not recorded", () => {
  assert.match(card(dropped, "marrowby"), /<h2[^>]*>Marrowby<\/h2><p class="card-note">Given name not recorded./);
});
check("a trailing question mark on a name is dropped", () => {
  assert.match(card(dropped, "fitz-spouse"), /<h2[^>]*>Maren<\/h2>(?!<p class="card-note">)/);
});
check("a person married twice lists both spouses, each union's children under them", () => {
  const c = card(dropped, "ignatius");
  assert.match(c, /Perpetua Clove/);
  assert.match(c, /Rosalind Thatch/);
  const k = (who) => dropped.ids.get(who);
  assert.deepEqual(dropped.map.couples.filter((c) => c.includes(k("ignatius"))).map((c) => c.find((x) => x !== k("ignatius"))).sort(), [k("perpetua"), k("rosalind")].sort());
});
check("birth order counts the children of one union", () => {
  assert.match(card(dropped, "wren"), /Generation II &middot; second of three children/);
  assert.match(card(dropped, "ottoline"), /only child/);
  assert.match(card(dropped, "fitz"), /only child/);
});
check("half brothers and sisters are named apart from full ones", () => {
  const c = card(dropped, "ottoline");
  assert.match(c, /<dt>Half brothers and sisters<\/dt><dd><ul><li><a href="#[^"]+">Fitz<\/a>/);
  assert.doesNotMatch(c, /<dt>Brothers and sisters<\/dt>/);
});
check("a union naming an unknown person is refused", () => {
  assert.throws(() => renderSite({ people: [{ id: "a" }], unions: [{ id: "u", partners: ["a", "zz"], children: [] }] }, { asOf: 2026 }), /unknown person: zz/);
});
check("a child of two unions is refused", () => {
  const doc = { ...fixture, unions: [...fixture.unions, { id: "ux", partners: ["wren", "barnaby"], children: ["hollis"] }] };
  assert.throws(() => renderSite(doc, { asOf: 2026 }), /hollis is a child of two unions/);
});
check("a person outside the founder's tree is refused", () => {
  const doc = { ...fixture, people: [...fixture.people, { id: "stray", name: "Stray" }] };
  assert.throws(() => renderSite(doc, { asOf: 2026 }), /outside the founder's tree: stray/);
});
for (const c of JSON.parse(readFileSync(mapPath, "utf8")).cases) {
  check(`the map: ${c.name}`, () => {
    const site = renderSite({ people: c.people, unions: c.unions, collections: c.collections }, { asOf: c.asOf });
    const back = new Map([...site.ids].map(([data, k]) => [k, data]));
    const named = (k) => back.get(k);
    const published = JSON.stringify(site.map);
    for (const [who, want] of Object.entries(c.nodes)) {
      const n = site.map.nodes.find((x) => x.id === site.ids.get(who));
      assert.deepEqual({ kind: n.kind, title: n.title, mark: n.mark, line: n.line, summary: n.summary, footer: n.footer }, want, who);
    }
    assert.equal(site.map.nodes.length, c.people.length);
    assert.deepEqual(site.map.edges.map(([a, b]) => [named(a), named(b)]).sort(), c.edges.map((e) => [...e]).sort());
    assert.deepEqual(site.map.couples.map(([a, b]) => [named(a), named(b)]), c.couples);
    for (const p of c.people) assert.doesNotMatch(published, new RegExp(`"${p.id}"`), `the data id ${p.id}`);
    for (const text of c.absent) assert.ok(!published.includes(text), `the map carries ${text}`);
    if (c.chips) {
      const chips = site.collections.map((x) => ({ ...x, members: x.members.map(named).sort() }));
      assert.deepEqual(chips, c.chips.map((x) => ({ ...x, members: [...x.members].sort() })));
    }
    if (c.island) {
      const island = /<script type="application\/json" id="tree-data">([\s\S]*?)<\/script>/.exec(site.body)[1];
      assert.equal((island.match(/[<>]/g) ?? []).length, c.island.angles);
      assert.deepEqual(JSON.parse(island).nodes.map((n) => n.title).sort(), [...c.island.titles].sort());
    }
  });
}
for (const c of JSON.parse(readFileSync(templatesPath, "utf8")).cases) {
  check(`the generator: ${c.name}`, () => {
    const dir = mkdtempSync(join(tmpdir(), "tree-template-"));
    mkdirSync(join(dir, "template"));
    writeFileSync(join(dir, "template", "index.html"), c.index);
    const out = join(dir, "out");
    const run = spawnSync(process.execPath, [builderPath, "--template", join(dir, "template"), "--data", fixturePath, "--as-of", "2026", "--out", out, ...(c.args ?? [])], { encoding: "utf8" });
    assert.equal(run.status, c.exit, run.stderr);
    const page = c.exit ? "" : readFileSync(join(out, "index.html"), "utf8");
    for (const text of c.carries ?? []) assert.ok(page.includes(text), `the page carries ${text}`);
    for (const text of c.lacks ?? []) assert.ok(!page.includes(text), `the page lacks ${text}`);
    if (c.exit) {
      assert.ok(run.stderr.includes(c.message), run.stderr);
      assert.ok(!existsSync(out), "a refused run leaves no out directory");
    } else assert.ok(existsSync(join(out, "index.html")));
  });
}
check("text from the data is escaped", () => {
  const site = renderSite(edit("wren", { name: "<img src=x onerror=alert(1)>" }), { asOf: 2026 });
  assert.doesNotMatch(site.body, /<img src=x/);
  assert.match(site.body, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

const files = [];
const walk = (d) => readdirSync(d).forEach((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : files.push(join(d, n))));
walk(built);
const index = readFileSync(join(built, "index.html"), "utf8");

check("the built page asks not to be indexed", () => {
  assert.match(index, /<meta name="robots" content="noindex, nofollow">/);
});
check("the built page carries a strict content policy", () => {
  assert.match(index, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'/);
});
check("the built page has no inline script, style or handler; its one data island is JSON, never run", () => {
  assert.doesNotMatch(index, /<script(?![^>]*\bsrc=)(?![^>]*type="application\/json")[^>]*>/i);
  assert.equal(index.match(/<script type="application\/json"/g)?.length, 1);
  assert.doesNotMatch(index, /<style|\sstyle=|\son[a-z]+=/i);
});
check("every built file is reached by a relative path", () => {
  for (const f of files.filter((f) => /\.(html|css|js)$/.test(f))) {
    const text = readFileSync(f, "utf8");
    assert.doesNotMatch(text, /(?:href|src)\s*=\s*["']?\/(?!\/)|url\(\s*["']?\/(?!\/)/i, relative(built, f));
  }
});
check("the built root holds only index.html and the assets the page loads", () => {
  assert.deepEqual(strayFiles(built), []);
  const root = mkdtempSync(join(tmpdir(), "tree-root-"));
  mkdirSync(join(root, "assets"));
  for (const f of ["index.html", "assets/a.js", "assets/a.css", "assets/b.woff2", "assets/a.js.map", ".env", "tree.json", "assets/x.svg"]) writeFileSync(join(root, f), "");
  assert.deepEqual(strayFiles(root).sort(), [".env", "assets/a.js.map", "assets/x.svg", "tree.json"]);
});
check("the built page is the fixture's tree", () => {
  assert.match(index, /<title>Quillfeather<\/title>/);
  assert.match(index, /Five generations from Ambrose Quillfeather/);
});

if (failures) {
  console.log(`tree site: FAILED (${failures} failures)`);
  process.exit(1);
}
console.log("tree site: ok");
