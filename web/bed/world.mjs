import { createHash } from "node:crypto";
export const NAMES = Number(process.env.NAMES ?? 906);
const SEATS = 42, INDEXES = 7, ISSUES = 213, ARIAS = 1490, HELD = 89;
const hex = (kind, i) => createHash("sha256").update(kind + i).digest("hex").slice(0, 32);
const now = Date.now(), iso = (ago) => new Date(now - ago).toISOString();
const words = "lamp harbor quill ember lattice orchard pebble signal thicket velvet willow zephyr anchor bramble copper drift".split(" ");
const said = (n, i) => Array.from({ length: n }, (_, k) => words[(i * 7 + k * 5) % words.length]).join(" ");
export function makeWorld() {
  const forms = new Map(), rows = [], arias = {};
  const seatId = (i) => "@" + hex("seat", i);
  const boss = (i) => (i === 0 ? undefined : seatId(i < 7 ? 0 : 1 + (i % 6)));
  const row = (id, name, target) => rows.push([id, { id, kind: "form", name, state: "form", active_at: now - 1e6, ...(target && { target }) }]);
  for (let i = 0; i < SEATS; i++) {
    const id = seatId(i), name = "Seat " + i + " " + said(2, i), target = hex("aria", i * 9), above = boss(i);
    row(id, name, target);
    forms.set(id, { name, "role-name": name, "target-aria": target, charter: said(120, i), chartered: { seat: i ? "lead" : "king", root: seatId(0), ...(above && { "reports-to": above }) }, ...(i < INDEXES && { "august-index": "@" + hex("index", i) }) });
  }
  for (let q = 0; q < INDEXES; q++) {
    const id = "@" + hex("index", q), name = "august index " + said(2, q), issues = {};
    for (let k = q; k < ISSUES; k += INDEXES) {
      const up = k >= INDEXES * 6 ? k - INDEXES * (3 + (k % 4)) : undefined, form = "@" + hex("issue", k);
      issues[hex("i", k).slice(0, 12)] = { form, title: "Issue " + k + ": " + said(5 + (k % 9), k), type: k % 11 === 3 ? "QUESTION" : k % 13 === 5 ? "REVIEW" : "TASK", state: k % 3 === 0 ? "CLOSED" : k % 5 === 0 ? "CLAIMED" : "NEW", priority: ["NEXT", "LATER", "NOW"][k % 17 === 0 ? 2 : k % 2], asked_at: iso(k * 3e6), ...(k % 3 === 0 && { result: "DONE" }), ...(k % 5 === 0 && { holder: { role: { name: "Seat 3" } }, until: iso(-36e5) }), ...(k % 11 === 3 && { answerer: "miller" }), ...(up !== undefined && { parent: form + "#" + hex("i", up).slice(0, 12) }) };
    }
    for (const [k, v] of Object.entries(issues)) { const up = v.parent?.split("#")[1]; if (up && issues[up]) (issues[up].children ??= []).push(v.form + "#" + k); }
    row(id, name); forms.set(id, { name, august_index: { owner: { form: seatId(q), name: "Seat " + q }, issues } });
  }
  for (let i = 0; rows.length < NAMES; i++) {
    const id = "@" + (i < ISSUES ? hex("issue", i) : hex("other", i)), name = (i < ISSUES ? "august " : "") + said(3, i) + " " + i;
    row(id, name, i >= ISSUES && i < ISSUES + HELD - SEATS ? hex("aria", i) : undefined);
    forms.set(id, i < ISSUES ? { name, august: { id: hex("i", i).slice(0, 12), title: "Issue " + i, text: said(150, i), state: "NEW", type: "TASK", asked: { at: iso(i * 3e6) } } } : { name, note: said(200, i) });
  }
  const at = [arias];
  for (let i = 0; i < ARIAS; i++) {
    const id = hex("aria", i), node = { id, state: i % 100 === 0 ? "active" : i % 45 === 0 ? "idle" : "dormant", mantra: said(6, i), active_at: now - i * 6e4, ctx: 1000 * (i % 900), ctx_limit: 1e6, cwd: "/srv/work", forks: {} };
    const depth = i % 9; at[depth][said(2, i).replace(" ", "-") + "-" + i] = node; at[depth + 1] = node.forks;
  }
  const prune = (l) => Object.values(l).forEach((n) => (Object.keys(n.forks).length ? prune(n.forks) : delete n.forks));
  prune(arias);
  rows.forEach(([id, r]) => (arias[id] = r));
  forms.set("@arias", { arias, peers: {} });
  forms.set("@troupe", { "bed-node": { self: true, form: "@arias" } });
  forms.set("@topology", {});
  const labelOf = (id) => Object.keys(arias).find((k) => arias[k].id === id);
  const seats = Array.from({ length: SEATS }, (_, i) => labelOf(hex("aria", i * 9))).filter(Boolean);
  const others = Object.keys(arias).filter((k) => arias[k].kind !== "form" && !seats.includes(k));
  return { forms, mute: seatId(5), seats, others, index: (q) => "@" + hex("index", q) };
}
