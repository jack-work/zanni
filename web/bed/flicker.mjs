import { webkit } from "@playwright/test";
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { startBed } from "./bed.mjs";
import { startLife } from "./life.mjs";
import { emptyCards } from "./pixels.mjs";
const [dir = "dist-order", name = "look"] = process.argv.slice(2), REST = Number(process.env.REST ?? 20000), VIDEO = process.env.VIDEO !== "0";
const out = `test-results/bed/${name}`; rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const b = await webkit.launch(), bed = await startBed({ dir, mute: false, port: 0 });
const c = await b.newContext({ viewport: { width: 393, height: 659 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, ...(VIDEO && { recordVideo: { dir: out, size: { width: 393, height: 659 } } }) });
const p = await c.newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.addInitScript({ content: readFileSync(new URL("probe.js", import.meta.url), "utf8") });
const wait = (ms) => p.waitForTimeout(ms);
const phase = (n) => p.evaluate((x) => { probe.phase = x; probe.on = x !== ""; }, n);
const box = (t) => p.evaluate((t) => { const e = [...document.querySelectorAll(".zr-tp-sheet article")].find((k) => k.textContent.includes(t)); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y }; }, t);
if (VIDEO) await p.addInitScript(() => { probe.clock = true; });
await p.addInitScript(() => { probe.phase = "arrive"; probe.on = true; });
await p.goto(bed.url); await p.waitForSelector(".ordine-node"); await wait(2500);
await phase(""); await p.evaluate(() => { probe.learn = true; }); await wait(300); await p.evaluate(() => { probe.learn = false; }); const known = await p.evaluate(() => probe.known());
const life = startLife(bed);
await phase("rest, untouched"); await wait(REST);
await phase("pan"); await p.evaluate(() => glide([[31, 20, 420, 60, 300]], 60)); await wait(400); await p.evaluate(() => glide([[31, 60, 300, 20, 420]], 60)); await wait(600);
await phase("rest, after a touch"); await wait(REST);
await phase("pinch"); await p.evaluate(() => glide([[41, 170, 300, 130, 300], [42, 220, 300, 260, 300]], 50)); await wait(300); await p.evaluate(() => glide([[41, 130, 300, 170, 300], [42, 260, 300, 220, 300]], 50)); await wait(600);
await phase("drag a card"); const k = await p.evaluate(() => { const v = document.querySelector(".ordine-viewport").getBoundingClientRect(); const e = [...document.querySelectorAll(".zr-tp-sheet article")].slice(1).find((q) => { const r = q.getBoundingClientRect(); return r.left > v.left && r.top > v.top + 20 && r.bottom < v.top + 260; }); if (!e) throw new Error("no card in view to drag"); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y }; }); await p.evaluate(([x, y]) => glide([[51, x, y, x + 40, y + 90]], 60, 420), [k.x + 80, k.y + 14]); await wait(800);
await phase("fold and unfold"); for (let i = 0; i < 2; i++) { await p.evaluate(() => [...document.querySelectorAll(".zr-tp-sheet article")].find((k) => k.textContent.includes("Seat 1 ")).querySelector(".ordine-fold").click()); await wait(900); }
await phase("pan fast"); for (const [a, z] of [[620, 80], [620, 80], [620, 80], [80, 620], [80, 620], [80, 620]]) { await p.evaluate(([a, z]) => glide([[61, 15, a, 15, z]], 5), [a, z]); await wait(120); } await wait(500);
await phase("flick"); for (let i = 0; i < 16; i++) { const up = i % 8 < 4; await p.evaluate((up) => glide([[62, 15, up ? 560 : 80, 15, up ? 80 : 560]], 3), up); await wait(60); } await wait(500);
await phase("find, open alone and back"); await p.locator("[type=search]").tap(); await p.keyboard.type("seat 20"); await wait(200); await p.locator(".com-found button").first().tap(); await wait(1200);
for (let i = 0; i < 2; i++) { await p.getByRole("button", { name: "Open alone" }).tap(); await wait(900); await p.goBack(); await wait(1200); }
await phase(""); life.stop();
const frames = await p.evaluate(() => probe.frames);
const video = VIDEO ? await p.video().path() : undefined;
await Promise.race([c.close(), wait(4000).catch(() => {})]); await Promise.race([b.close(), new Promise((r) => setTimeout(r, 2000))]); bed.stop();
writeFileSync(out + "/frames.json", JSON.stringify({ frames, told: life.told }));
const order = ["arrive", "rest, untouched", "rest, after a touch", "pan", "pinch", "drag a card", "fold and unfold", "pan fast", "flick", "find, open alone and back"]; let red = 0;
console.log(`${name}  (frames | svg writes, of them with nothing changed | frames with the lines dimmed, least opacity | frames with a line off its card, farthest | frames with a card faded | frames with a card in view but empty, most px of it in view)`);
for (const ph of order) {
  const f = frames.filter((x) => x.phase === ph), sum = (g) => f.reduce((n, x) => n + g(x), 0), has = (g) => f.filter(g).length;
  const dim = has((x) => x.dim < 0.99), off = has((x) => x.off > 0), same = has((x) => x.same), life_ = life.told.filter((e) => f.length && e.at >= f[0].t && e.at <= f.at(-1).t);
  if (ph !== "arrive") red += dim + off + same;
  console.log(`${ph.padEnd(20)} ${String(f.length).padStart(5)} | ${sum((x) => x.records)} in ${has((x) => x.records)} frames, ${same} the same | ${dim}, ${f.length ? Math.min(...f.map((x) => x.dim)) : "-"} | ${off}, ${Math.max(0, ...f.map((x) => x.far))} px | ${has((x) => x.faded)} | ${has((x) => x.blank)}, ${Math.max(0, ...f.map((x) => x.cut))} px${life_.length ? ` | life: ${life_.length} events, ${life_.filter((e) => e.shown).length} shown` : ""}`);
}
const seen = VIDEO ? emptyCards(video, frames, 393, 659) : undefined;
if (seen) {
  const where = new Map(); for (const e of seen.empty) where.set(e.phase, [...(where.get(e.phase) ?? []), e.picture]);
  console.log(`pixels: ${seen.cards} cards judged ${seen.judged} times, EMPTY ${seen.empty.length} times` + [...where].map(([ph, l]) => `; ${ph}: ${l.length} in pictures ${[...new Set(l)].slice(0, 6).join(" ")}`).join(""));
  red += seen.empty.length;
}
console.log("cards asleep out of view, at most:", Math.max(...frames.map((x) => x.asleep))); console.log("frames with a card in the hand:", frames.filter((x) => x.lifted).length); if (!frames.some((x) => x.lifted)) red++; console.log("cards whose line is followed:", known); console.log(red ? "RED " + red : "GREEN", errs.length ? "ERR " + [...new Set(errs)].join(" | ") : ""); if (video) console.log("video", video);
process.exit(red || errs.length ? 1 : 0);
