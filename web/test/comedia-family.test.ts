import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { layPicture, retie } from "../../packages/react/src/tree-picture-layout";
import { familyTree, isFamily, KIN } from "../src/comedia/family";
import { matching, spelledAs } from "../src/comedia/find";

type Doc = { people: { id: string; name: string }[]; unions: { id: string; partners: string[]; children: string[] }[] };
const doc = JSON.parse(readFileSync("tree/fixture.json", "utf8")) as Doc;
const inOrder = (ids: string[]) => Object.fromEntries(ids.map((id, order) => [id, { order }]));
const without = (o: object) => Object.fromEntries(Object.entries(o).filter(([k, v]) => k !== "id" && v !== null));
const root = {
  people: Object.fromEntries(doc.people.map((p, order) => [p.id, { ...without(p), order }])),
  unions: Object.fromEntries(doc.unions.map((u, order) => [u.id, { order, partners: inOrder(u.partners), children: inOrder(u.children) }])),
};
const form = "@c0ffee7ec0ffee7ec0ffee7ec0ffee7e";
const drawn = familyTree(form, root);
const lay = (places = {}) =>
  layPicture(drawn.nodes.map((n) => ({ id: n.id, parent: n.parent })), { layout: "auto", indent: 34, widthOf: () => 196, heightOf: () => 70 }, places, drawn.plan);

describe("a family tree on the canvas", () => {
  it("is known by its shape", () => {
    expect(isFamily(root)).toBe(true);
    for (const other of [{}, { people: {} }, { people: [], unions: [] }, { august: {}, unions: {} }]) expect(isFamily(other)).toBe(false);
  });

  it("shows every person once, and no id tells a name", () => {
    expect(new Set(drawn.nodes.map((n) => n.id)).size).toBe(doc.people.length);
    for (const n of drawn.nodes) expect(n.id).toMatch(new RegExp("^" + KIN + "[0-9a-f]{16}$"));
  });

  it("ties every child to both its parents", () => {
    const { knots } = lay();
    const kids = doc.unions.flatMap((u) => u.children);
    expect([...knots!.values()].flatMap((k) => k.downs).length).toBe(kids.length);
    const wed = doc.unions.filter((u) => u.partners.length === 2).length;
    expect([...knots!.values()].filter((k) => k.ups.length === 2).length).toBe(wed);
    for (const k of knots!.values()) expect(k.still).toBe(true);
  });

  it("a moved person takes the branch along, and only the ties to the rest are drawn anew", () => {
    const tidy = lay();
    const head = drawn.nodes.find((n) => n.parent && drawn.nodes.some((k) => k.parent === n.id))!;
    const own = tidy.byId.get(head.id)!;
    const up = tidy.byId.get(head.parent!)!;
    const laid = lay({ [head.id]: { x: own.x - up.x + 300, y: own.y - up.y + 200 } });
    const far = (id: string, l: typeof tidy) => [l.byId.get(id)!.x - l.byId.get(head.id)!.x, l.byId.get(id)!.y - l.byId.get(head.id)!.y];
    for (const n of drawn.nodes) if (n.parent === head.id) expect(far(n.id, laid)).toEqual(far(n.id, tidy));
    const loose = [...laid.knots!.values()].filter((k) => !k.still);
    expect(loose.length).toBe(1);
    const { legs } = retie(loose[0]!, (id) => laid.byId.get(id)!);
    const at = loose[0]!.downs.indexOf(head.id);
    const box = laid.byId.get(head.id)!;
    expect(legs[at]!.at(-1)).toEqual({ x: box.x + 98, y: box.y });
  });

  const finds: [string, string, string | undefined, string[]?][] = [
    ["cuthbert", "Cuthbert Quillfeather", undefined],
    ["cuddy", "Cuthbert Quillfeather", "Cuddy"],
    ["Ó Cleitín", "Cuthbert Quillfeather", "Cuthbert Ó Cleitín", ["Hollis"]],
    ["o cleitin", "Cuthbert Quillfeather", "Cuthbert Ó Cleitín", ["Hollis"]],
    ["cuddy quillfeather", "Cuthbert Quillfeather", "Cuddy"],
    ["ni bhairnis", "Odile Varnish", "Odile Ní Bhairnis"],
  ];
  it.each(finds)("Find: %s leads to the card of %s", (query, title, other, more = []) => {
    const [first, ...rest] = matching(drawn.nodes, query);
    expect([first?.title, ...rest.map((n) => n.title)]).toEqual([title, ...more]);
    expect(spelledAs(first!, query)).toBe(other);
  });

  it("Find does not look into where a spelling comes from", () => {
    expect(matching(drawn.nodes, "census")).toEqual([]);
  });

  it("an empty tree says that it can not be drawn", () => {
    const [only, ...more] = familyTree(form, { people: {}, unions: {} }).nodes;
    expect([only?.state.word, more.length]).toEqual(["can not be drawn as a family tree", 0]);
  });

  it("one person alone is drawn as one card", () => {
    const alone = familyTree(form, { people: { a: { name: "Orrin" } }, unions: { u: { partners: { a: { order: 0 } } } } });
    expect(alone.nodes.map((n) => [n.title, n.tags])).toEqual([["Orrin", undefined]]);
  });
});
