import { applyRoot, inverse, type JsonObject, type Patch } from "figaro-forms";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { layPicture } from "../../packages/react/src/tree-picture-layout";
import { wayBetween } from "../../packages/react/src/tree-picture-way";
import { birthsOf, kinChange, putBack, removedIn, tears, unionsIn, wedIn, type KinAct, type KinAsk } from "../src/comedia/family-acts";
import { familyDoc, faultsIn, faultsOf, familyTree, holesIn, islandsOf, kinId } from "../src/comedia/family";
import { inCircle, linksOf } from "../src/comedia/family-doc";

type Doc = { people: { id: string }[]; unions: { id: string; partners: string[]; children: string[] }[] };
const doc = JSON.parse(readFileSync("tree/fixture.json", "utf8")) as Doc;
const inOrder = (ids: string[]) => Object.fromEntries(ids.map((id, order) => [id, { order }]));
const root = {
  people: Object.fromEntries(doc.people.map((p, order) => [p.id, { name: (p as { name?: string }).name ?? "?", order }])),
  unions: Object.fromEntries(doc.unions.map((u, order) => [u.id, { order, partners: inOrder(u.partners), children: inOrder(u.children) }])),
} as unknown as JsonObject;
const F = "@7e1a0000000000000000000000000005";
const WIDE = 196;
const TALL = 70;

function faultOfPicture(r: JsonObject): string {
  const { nodes, plan } = familyTree(F, r);
  const wanted = new Set([...Object.keys(r.people as object), ...holesIn(r)].map((p) => kinId(F, p)));
  if (wanted.size !== nodes.length || !nodes.every((n) => wanted.has(n.id))) return "a card is lost or stands twice";
  const rows: { id: string; parent: string | undefined }[] = [];
  const walk = (up: string | undefined) => nodes.filter((n) => n.parent === up).forEach((n) => (rows.push({ id: n.id, parent: up }), walk(n.id)));
  walk(undefined);
  if (rows.length !== nodes.length) return "a card hangs on nobody";
  const laid = layPicture(rows, { layout: "auto", indent: 34, widthOf: () => WIDE, heightOf: () => TALL }, {}, plan);
  const [...boxes] = laid.nodes;
  for (const [i, a] of boxes.entries()) {
    if (!Number.isFinite(a.x + a.y)) return "a card has no place";
    if (boxes.slice(i + 1).some((b) => a.x < b.x + WIDE && b.x < a.x + WIDE && a.y < b.y + TALL && b.y < a.y + TALL)) return "a card lies over another";
  }
  const tied = new Set([...laid.knots!.values()].flatMap((k) => k.ups.flatMap((u) => [...k.ups, ...k.downs].map((d) => u + d))));
  for (const k of laid.knots!.values()) {
    if (!k.far) continue;
    const [a, b] = k.ups.map((id) => laid.byId.get(id)!);
    const way = wayBetween(a!, b!, boxes);
    if (!way) return "a long line finds no way between the cards";
    const touches = (p: { x: number; y: number }, c: typeof a) => (p.x === c!.x || p.x === c!.x + WIDE) && p.y > c!.y && p.y < c!.y + TALL;
    if (!touches(way[0]!, a) || !touches(way.at(-1)!, b)) return "a long line ends beside its card";
    const legs = way.slice(1).map((q, i) => [way[i]!, q] as const);
    if (legs.some(([p, q]) => p.x !== q.x && p.y !== q.y)) return "a long line runs aslant";
    if (legs.some(([p, q]) => boxes.some((c) => Math.max(p.x, q.x) > c.x && Math.min(p.x, q.x) < c.x + WIDE && Math.max(p.y, q.y) > c.y && Math.min(p.y, q.y) < c.y + TALL))) return "a long line runs behind a card";
  }
  const born = new Set<string>();
  for (const u of unionsIn(r)) {
    const kids = u.children.filter((c) => !faultsOf(r).twice.has(c) && !faultsOf(r).circle.has(c));
    for (const c of [...u.partners, ...kids]) if (!u.partners.some((p) => p === c || tied.has(kinId(F, p) + kinId(F, c)) || tied.has(kinId(F, c) + kinId(F, p)))) return "a tie is not drawn";
    kids.forEach((c) => born.add(c));
  }
  return "";
}

const people = Object.keys(root.people as object);
const sure = (r: JsonObject, ask: KinAsk) => kinChange(r, { ...ask, sure: true });

describe("no couple the page allows can empty it", () => {
  it("every pair is drawn, over the generations too, or refused because one descends from the other or they are a couple", () => {
    let drawn = 0;
    for (const [i, a] of people.entries()) for (const b of people.slice(i + 1)) {
      const change = sure(root, { act: "tie", person: a, other: b });
      if ("why" in change) {
        expect(change.why, a + " " + b).toMatch(/descends|already/);
        continue;
      }
      drawn++;
      expect(faultOfPicture(applyRoot(change.patch, root)), a + " " + b).toBe("");
    }
    expect(drawn).toBeGreaterThan(100);
  });

  it("couples of one generation still stand side by side, with a couple over generations beside them", () => {
    const pair = people.flatMap((a) => people.map((b) => [a, b] as const)).find(([a, b]) => wedIn(root, a)[0]?.partners[0] === a && wedIn(root, b).length > 0 && "patch" in sure(root, { act: "tie", person: a, other: b }) && !birthsOf(root, a).length)!;
    const change = sure(root, { act: "tie", person: pair[0], other: pair[1] });
    if ("why" in change) throw new Error(change.why);
    const at = familyTree(F, applyRoot(change.patch, root)).plan!(() => ({ width: WIDE, height: TALL })).at;
    for (const u of doc.unions.filter((one) => one.partners.length === 2)) {
      const [x, y] = u.partners.map((p) => at.get(kinId(F, p))!);
      expect(x!.y, u.id).toBe(y!.y);
    }
  });

  it("a couple over generations changes nobody's generation", () => {
    const word = (r: JsonObject) => new Map(familyTree(F, r).nodes.map((n) => [n.id, n.state.word]));
    const before = word(root);
    let far = 0;
    for (const [i, a] of people.entries()) for (const b of people.slice(i + 1)) {
      const change = sure(root, { act: "tie", person: a, other: b });
      if ("why" in change || before.get(kinId(F, a)) === before.get(kinId(F, b))) continue;
      const now = word(applyRoot(change.patch, root));
      const moved = people.filter((p) => now.get(kinId(F, p)) !== before.get(kinId(F, p)));
      expect(moved, a + " " + b).toEqual([]);
      far++;
    }
    expect(far).toBeGreaterThan(20);
  });

  it("nobody becomes his own ancestor, by the other parent either", () => {
    for (const other of people) for (const u of wedIn(root, other)) for (const person of people) {
      const free = structuredClone(root) as any;
      for (const v of Object.values(free.unions) as any[]) delete v.children[person];
      const change = kinChange(free, { act: "born", person, other, union: u.id });
      if ("patch" in change) expect(inCircle(linksOf(unionsIn(applyRoot(change.patch, free)))).size, person + " " + other).toBe(0);
    }
  });
});

function dice(seed: number) {
  let s = seed * 7919;
  const roll = () => (s = (s * 48271) % 2147483647) / 2147483647;
  return { roll, one: <T,>(list: readonly T[]): T => list[Math.floor(roll() * list.length)] as T };
}

const ACTS: KinAct[] = ["partner", "child", "child", "parent", "tie", "tie", "born", "unborn", "untie", "remove", "remove"];

function someWrite(r: JsonObject, { roll, one }: ReturnType<typeof dice>, undo: Patch[]): Patch | undefined {
  const kind = roll();
  const patchIn = (change: ReturnType<typeof kinChange>) => ("patch" in change ? change.patch : undefined);
  if (kind < 0.15) {
    const list = removedIn(r);
    return list.length > 0 ? patchIn(putBack(r, one(list).id)) : undefined;
  }
  if (kind < 0.25) return undo.shift();
  const act = one(ACTS);
  const person = one(Object.keys(r.people as object));
  const other = one(Object.keys(r.people as object));
  const wed = wedIn(r, person);
  const lone = wed.find((u) => u.partners.length === 1);
  const union = act === "child" || act === "untie" ? wed.at(-1)?.id : act === "born" ? wedIn(r, other)[0]?.id : act === "unborn" ? birthsOf(r, person)[0]?.id : roll() < 0.7 ? lone?.id : undefined;
  const leaver = act === "untie" ? one(wed.at(-1)?.partners ?? [person]) : undefined;
  return patchIn(sure(r, { act, person, other, name: "New", ...(union && { union }), ...(leaver && { leaver }) }));
}

function mendings(r: JsonObject): KinAsk[] {
  const { circle, twice, crowded } = faultsOf(r);
  const [main = [], ...rest] = islandsOf(familyDoc(r));
  return [
    ...[...holesIn(r)].flatMap((person): KinAsk[] => [{ act: "mend", person, name: "Again" }, { act: "clear", person }]),
    ...[...twice, ...circle].flatMap((person) => birthsOf(r, person).map((u): KinAsk => ({ act: "unborn", person, union: u.id }))),
    ...[...crowded].flatMap((person) => wedIn(r, person).filter((u) => u.partners.length > 2).map((u): KinAsk => ({ act: "untie", person, union: u.id, leaver: person }))),
    ...[...crowded, ...circle].map((person): KinAsk => ({ act: "remove", person })),
    ...rest.flat().flatMap((person): KinAsk[] => [{ act: "born", person, other: main[0]! }, { act: "tie", person, other: main[0]!, sure: true }, { act: "remove", person }]),
  ];
}

const steps = (r: JsonObject): JsonObject[] => mendings(r).map((ask) => kinChange(r, ask)).flatMap((c) => ("patch" in c ? [applyRoot(c.patch, r)] : []));

it("a child of two families has a line to both", () => {
  const twice = structuredClone(root) as any;
  const child = people.find((p) => wedIn(root, p).length === 0 && birthsOf(root, p).length > 0)!;
  const one = doc.unions.find((u) => u.children.includes(child))!;
  const stranger = doc.unions.find((u) => u !== one && u.partners.length === 2)!;
  twice.unions[stranger.id].children[child] = { order: 9 };
  const { plan, nodes } = familyTree(F, twice);
  const far = plan!(() => ({ width: WIDE, height: TALL })).knots.filter((k) => k.far).map((k) => k.ups);
  const later = doc.unions.indexOf(stranger) > doc.unions.indexOf(one) ? stranger : one;
  expect(far).toEqual(later.partners.map((p) => [kinId(F, p), kinId(F, child)]));
  expect(nodes.find((n) => n.id === kinId(F, child))?.tags?.map((t) => t.word)).toContain("child of two families");
  expect(faultOfPicture(twice)).toBe("");
});

describe("writes that cross", () => {
  let torn = 0;
  it.each((process.env.KIN_SEEDS ?? "1 2 3 4 5 6").split(" ").map(Number))("whatever two people do at once, the tree is drawn, and the pane can mend it: %i", (seed) => {
    const rolls = dice(seed);
    for (let game = 0; game < 12; game++) {
      let r = root;
      const undo: Patch[] = [];
      for (let step = 0; step < 16; step++) {
        const both = [someWrite(r, rolls, undo), someWrite(r, rolls, undo)].filter((p) => p !== undefined).filter((p) => !tears(p, r));
        for (const patch of both) {
          r = applyRoot(patch, r);
          if (rolls.roll() < 0.4) undo.push(inverse(patch));
        }
        const where = `seed ${seed} game ${game} step ${step}`;
        expect(faultOfPicture(r), where).toBe("");
        if (faultsIn(r) > 1) torn++;
        for (let left = faultsIn(r); left > 1 && rolls.roll() < 0.9; left = faultsIn(r)) {
          const better = steps(r).find((next) => faultsIn(next) < left) ?? steps(r).flatMap(steps).find((next) => faultsIn(next) < left);
          expect(better, where + " can not be mended: " + JSON.stringify(Object.entries(faultsOf(r)).map(([k, v]) => [k, [...(v as ReadonlySet<string>)]]))).toBeDefined();
          r = better!;
          expect(faultOfPicture(r), where + " mended").toBe("");
        }
      }
    }
  });

  it("and some of them did tear it, else this proves nothing", () => {
    expect(torn).toBeGreaterThan(10);
  });
});
