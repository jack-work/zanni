import { wayBetween } from "./tree-picture-way";
import { forksOf, retie, route, strokeOf, tipOf, type Box, type Knot, type Laid, type Point, type TiedKnot } from "./tree-picture-layout";

export interface Kept {
  readonly card: HTMLElement;
  face: string;
  height: number;
  box: Box | undefined;
  move: string;
  fade: string;
  picked: boolean;
  news: string | undefined;
  lines: readonly Box[];
  rank: number;
}

export type Offsets = ReadonlyMap<string, Point>;

type MakeSvg = (tag: string, attrs: Record<string, string>) => SVGElement;

const NOWHERE: Point = { x: 0, y: 0 };
const same = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y;
const shifted = (box: Box, by: Point): Box => ({ ...box, x: box.x + by.x, y: box.y + by.y });

function write(el: Element, name: string, value: string): void {
  if ((el.getAttribute(name) ?? "") !== value) el.setAttribute(name, value);
}

function sameKnots(a: Laid["knots"], b: Laid["knots"]): boolean {
  return a === b || JSON.stringify([...(a ?? [])]) === JSON.stringify([...(b ?? [])]);
}

export function sameLaid(a: Laid, b: Laid): boolean {
  if (a.nodes.length !== b.nodes.length || a.width !== b.width || a.height !== b.height) return false;
  return a.nodes.every((n, i) => {
    const m = b.nodes[i] as Box;
    const x = a.at.get(n.id) as Point;
    const y = b.at.get(m.id);
    return n.id === m.id && same(n, m) && n.width === m.width && n.height === m.height && y !== undefined && same(x, y) && a.parent.get(n.id) === b.parent.get(n.id) && a.falls.get(n.id) === b.falls.get(n.id);
  }) && sameKnots(a.knots, b.knots);
}

const LEFT_ALONE = new Set(["style", "aria-pressed"]);

export function morph(was: Element, now: Element): void {
  for (const { name, value } of now.attributes) if (!LEFT_ALONE.has(name) && was.getAttribute(name) !== value) was.setAttribute(name, value);
  for (const name of was.getAttributeNames()) if (!LEFT_ALONE.has(name) && !now.hasAttribute(name)) was.removeAttribute(name);
  const css = (now as HTMLElement).style.cssText;
  if ((was as HTMLElement).style.cssText !== css) (was as HTMLElement).style.cssText = css;
  morphInside(was, now);
}

export function morphInside(was: Element, now: Element): void {
  const fresh = [...now.childNodes];
  fresh.forEach((next, i) => {
    const old = was.childNodes[i];
    if (!old) was.append(next);
    else if (old instanceof Element && next instanceof Element && old.tagName === next.tagName && old.classList[0] === next.classList[0]) morph(old, next);
    else if (old.nodeType === 3 && next.nodeType === 3) {
      if (old.nodeValue !== next.nodeValue) old.nodeValue = next.nodeValue;
    } else old.replaceWith(next);
  });
  while (was.childNodes.length > fresh.length) was.lastChild?.remove();
}

export function seatCards(into: Element, wanted: readonly HTMLElement[]): void {
  const stay = new Set<Element>(wanted);
  for (const old of [...into.children]) if (!stay.has(old)) old.remove();
  const focused = into.ownerDocument.activeElement;
  let at = into.firstElementChild;
  for (const card of wanted) {
    if (card === at) at = at.nextElementSibling;
    else into.insertBefore(card, at);
  }
  if (focused instanceof HTMLElement && into.contains(focused) && into.ownerDocument.activeElement !== focused) focused.focus({ preventScroll: true });
}

export function moveCard(kept: Kept, by: Point, fade: number): void {
  const move = same(by, NOWHERE) ? "" : `translate(${by.x}px,${by.y}px)`;
  const pale = fade >= 1 ? "" : String(fade);
  if (kept.move !== move) kept.card.style.transform = kept.move = move;
  if (kept.fade !== pale) kept.card.style.opacity = kept.fade = pale;
}

interface Bunch {
  readonly caption?: Knot["caption"];
  readonly far?: boolean;
  readonly ends: readonly string[];
  readonly ink: (still: boolean) => { readonly routes: readonly (readonly Point[])[]; readonly tipped: readonly (readonly Point[])[] };
}

interface Wire {
  readonly g: SVGElement;
  readonly strokes: SVGElement;
  readonly forks: SVGElement;
  readonly tips: SVGElement;
  caption?: SVGElement;
}

export interface Lines {
  draw(laid: Laid, offsets: Offsets, chosen: string | undefined, pending?: string): void;
  clear(): void;
}

export function linesIn(root: SVGElement, svg: MakeSvg): Lines {
  const wires = new Map<string, Wire>();
  const lit = { strokes: svg("path", { class: "ordine-active" }), tips: svg("path", { class: "ordine-active ordine-tip" }) };
  const loose = { strokes: svg("path", { class: "ordine-active zr-tp-loose" }), tips: svg("path", { class: "ordine-active ordine-tip" }) };
  root.replaceChildren(lit.strokes, lit.tips);
  let drawn: Laid | undefined;
  let bent = new Set<string>();
  let unsaved: string | undefined;

  const wireFor = (up: string): Wire => {
    const old = wires.get(up);
    if (old) return old;
    const wire: Wire = {
      g: svg("g", {}),
      strokes: svg("path", { class: "ordine-command" }),
      forks: svg("path", { class: "ordine-junction" }),
      tips: svg("path", { class: "ordine-command ordine-tip" }),
    };
    wire.g.append(wire.strokes, wire.forks, wire.tips);
    root.insertBefore(wire.g, root.querySelector(":scope > path"));
    wires.set(up, wire);
    return wire;
  };

  return {
    draw(laid, offsets, chosen, pending) {
      const settled = drawn === laid && unsaved === pending;
      const of = (id: string): Point => offsets.get(id) ?? NOWHERE;
      const boxOf = (id: string, still: boolean): Box => (still ? (laid.byId.get(id) as Box) : shifted(laid.byId.get(id) as Box, of(id)));
      const line = (up: string, kid: string, still = false) => route(boxOf(up, still), boxOf(kid, still), laid.falls.get(up), laid.turns.get(kid));
      const tie = (knot: TiedKnot, still: boolean): Pick<Knot, "joint" | "legs"> => {
        if (knot.far) {
          const [a, b] = knot.ups.map((one) => boxOf(one, still)) as [Box, Box];
          return { joint: (still && wayBetween(a, b, laid.nodes)) || route(a, b, undefined), legs: [] };
        }
        if (!knot.apart) return still && knot.still ? knot : retie(knot, (one) => boxOf(one, still));
        const up = knot.ups[0] as string;
        const by = still ? NOWHERE : of(up);
        const legs = knot.downs.map((id, i) => {
          const along = !knot.strays[i] && (still || same(of(id), by));
          return along ? (knot.legs[i] ?? []).map((p) => ({ x: p.x + by.x, y: p.y + by.y })) : route(boxOf(up, still), boxOf(id, still), undefined);
        });
        return { joint: [], legs };
      };
      const bunches = new Map<string, Bunch>();
      if (laid.knots) for (const [id, knot] of laid.knots) {
        bunches.set(id, { caption: knot.caption, far: knot.far, ends: [...knot.ups, ...knot.downs], ink: (still) => { const { joint, legs } = tie(knot, still); const saved = legs.filter((_, i) => knot.downs[i] !== pending); return { routes: [joint, ...saved].filter((r) => r.length > 0), tipped: saved }; } });
      }
      else for (const [up, kids] of laid.under) {
        bunches.set(up, { ends: [up, ...kids], ink: (still) => { const routes = kids.filter((kid) => kid !== pending).map((kid) => line(up, kid, still)); return { routes, tipped: routes }; } });
      }
      if (drawn !== laid) for (const [id, wire] of wires) {
        if (bunches.has(id)) continue;
        wire.g.remove();
        wires.delete(id);
      }
      const bending = new Set<string>();
      for (const [id, { ends, ink, caption, far }] of bunches) {
        const by = of(ends[0] as string);
        const whole = ends.every((one) => same(of(one), by));
        if (!whole) bending.add(id);
        const wire = wireFor(id);
        const look = far ? "zr-tp-far" + (chosen !== undefined && ends.includes(chosen) ? " zr-tp-far-lit" : "") : "";
        write(wire.g, "class", look);
        write(wire.g, "transform", whole && !same(by, NOWHERE) ? `translate(${by.x},${by.y})` : "");
        if (settled && whole && !bent.has(id)) continue;
        const { routes, tipped } = ink(whole);
        if (caption) {
          if (!wire.caption) wire.g.append((wire.caption = svg("text", { class: "zr-tp-caption" })));
          write(wire.caption, "x", String(caption.x));
          write(wire.caption, "y", String(caption.y));
          if (wire.caption.textContent !== caption.text) wire.caption.textContent = caption.text;
        }
        write(wire.strokes, "d", routes.map(strokeOf).join(""));
        write(wire.tips, "d", tipped.map(tipOf).join(""));
        write(wire.forks, "d", (far ? routes.flatMap((r) => [r[0], r.at(-1)] as Point[]) : forksOf(routes)).map((p) => `M${p.x - 2.4},${p.y}a2.4,2.4 0 1,0 4.8,0a2.4,2.4 0 1,0 -4.8,0`).join(""));
      }
      bent = bending;
      drawn = laid;
      unsaved = pending;
      const routes: (readonly Point[])[] = [];
      const tipped: (readonly Point[])[] = [];
      if (chosen !== undefined && laid.knots) for (const knot of laid.knots.values()) {
        if (knot.far) continue;
        const above = knot.ups.includes(chosen);
        if (!above && !knot.downs.includes(chosen)) continue;
        const ends = [...knot.ups, ...knot.downs];
        const by = of(ends[0] as string);
        const rigid = !knot.apart && knot.still && ends.every((one) => same(of(one), by));
        const { joint, legs } = rigid ? knot : tie(knot, false);
        const slide = (r: readonly Point[]) => (rigid && !same(by, NOWHERE) ? r.map((p) => ({ x: p.x + by.x, y: p.y + by.y })) : r);
        const own = legs.filter((_, i) => knot.downs[i] !== pending && (above || knot.downs[i] === chosen)).map(slide);
        tipped.push(...own);
        routes.push(slide(joint), ...own);
      }
      else if (chosen !== undefined && laid.byId.has(chosen)) {
        for (const kid of laid.under.get(chosen) ?? []) if (kid !== pending) routes.push(line(chosen, kid));
        const up = laid.parent.get(chosen);
        if (up !== undefined && chosen !== pending) routes.push(line(up, chosen));
        tipped.push(...routes);
      }
      write(lit.strokes, "d", routes.map(strokeOf).join(""));
      write(lit.tips, "d", tipped.map(tipOf).join(""));
      const over = pending === undefined ? undefined : laid.parent.get(pending);
      const held = pending === undefined ? undefined : [...(laid.knots?.values() ?? [])].find((k) => k.downs.includes(pending));
      const way = pending === undefined || over === undefined ? [] : held ? (tie(held, false).legs[held.downs.indexOf(pending)] ?? []) : line(over, pending);
      if (way.length === 0) for (const el of [loose.strokes, loose.tips]) el.remove();
      else if (!loose.strokes.parentNode) lit.strokes.before(loose.strokes, loose.tips);
      write(loose.strokes, "d", strokeOf(way));
      write(loose.tips, "d", tipOf(way));
    },
    clear() {
      wires.clear();
      root.replaceChildren();
    },
  };
}
