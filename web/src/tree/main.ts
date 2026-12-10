import "./tree.css";
import "../../../assets/strati/strati.js";
import "../../../assets/albero/albero.js";

interface Person {
  readonly id: string;
  readonly gen: number;
  readonly kind: string;
  readonly title: string;
  readonly mark: string;
  readonly line: string;
  readonly summary: string;
  readonly footer: string;
}

interface Box {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Edge {
  readonly from: string;
  readonly to: string;
  readonly points: readonly Point[];
}

interface Family {
  readonly title: string;
  readonly founder: string;
  readonly nodes: readonly Person[];
  readonly edges: readonly [string, string][];
  readonly couples: readonly [string, string][];
}

const CARD = { width: 236, height: 132 };
const GAP = 30;
const { albero, strati } = globalThis as unknown as { albero: any; strati: any };
const host = document.getElementById("tree-map");
const island = document.getElementById("tree-data")?.textContent;
const family = island ? (JSON.parse(island) as Family) : null;
const map = host && family ? albero.mount(document, { label: "Family tree of " + family.title + ". Drag to pan. Use the buttons or pinch to zoom.", wholeFit: 0.2 }) : null;
const people = new Map((family?.nodes ?? []).map((p) => [p.id, p]));

if (host && family && map) {
  const bar = document.createElement("div");
  bar.className = "ordine-bar";
  const tools = document.createElement("div");
  tools.className = "ordine-tools";
  tools.append(...map.controls);
  bar.append(tools);
  const stage = document.createElement("div");
  stage.className = "ordine-stage";
  stage.append(map.viewport);
  host.append(bar, stage);
  const perGen = new Map<number, number>();
  for (const p of family.nodes) perGen.set(p.gen, (perGen.get(p.gen) ?? 0) + 1);
  const widest = Math.max(...perGen.values());
  const laid = strati.layout(
    { nodes: family.nodes.map((p) => ({ id: p.id, ...CARD, band: p.gen })), edges: family.edges.map(([from, to]) => ({ from, to })) },
    { routing: "orthogonal", width: widest * (CARD.width + GAP) + 48, maxColumns: Infinity, nodeGap: GAP },
  );
  const edges = hangFromCouples(laid.nodes, laid.edges, family.couples);
  const segments = strati.mergeSegments(edges);
  map.show({ ...laid, edges, segments, junctions: strati.junctions(segments), nodes: laid.nodes.map((n: { id: string }) => ({ ...n, kind: people.get(n.id)!.kind })), groups: [], labels: [] });
}

function hangFromCouples(nodes: readonly Box[], edges: readonly Edge[], couples: readonly [string, string][]): Edge[] {
  const box = new Map(nodes.map((n) => [n.id, n]));
  const beside = new Map<string, { key: string; x: number; y: number }>();
  for (const [a, b] of couples) {
    const one = box.get(a), two = box.get(b);
    if (!one || !two || one.y !== two.y) continue;
    const [left, right] = one.x < two.x ? [one, two] : [two, one];
    if (nodes.some((n) => n.y === left.y && n.x > left.x && n.x < right.x)) continue;
    const point = { key: a + "+" + b, x: Math.round((left.x + left.width + right.x) / 2), y: left.y + left.height / 2 };
    beside.set(a, point);
    beside.set(b, point);
  }
  const out: Edge[] = [];
  const hung = new Set<string>();
  for (const e of edges) {
    const point = beside.get(e.from);
    if (!point) {
      out.push(e);
      continue;
    }
    const seen = point.key + ">" + e.to;
    if (hung.has(seen)) continue;
    hung.add(seen);
    const [, exit, ...rest] = e.points;
    out.push({ ...e, from: point.key, points: [{ x: point.x, y: point.y }, { x: point.x, y: exit!.y }, ...rest] });
  }
  return out;
}

const cardOf = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`.ordine-node[data-role="${CSS.escape(id)}"]`);

function draw(picked: string | undefined): void {
  if (!map) return;
  map.drawCards(null, {
    node: (box: { id: string }) => {
      const p = people.get(box.id)!;
      return map.card(
        {
          id: p.id,
          title: p.title,
          mark: p.mark,
          line: p.line,
          summary: p.summary,
          tip: p.summary,
          picked: p.id === picked,
          onPick: () => (location.hash = p.id),
          footer: p.footer ? { text: p.footer, label: "Open " + p.title + ": " + p.footer, onToggle: () => (location.hash = p.id) } : null,
        },
        box,
      );
    },
  });
  map.drawLines(picked, strati.mergeSegments);
  const boxes = new Map<string, Box>(map.graph().nodes.map((b: Box) => [b.id, b]));
  for (const [a, b] of family!.couples) {
    const one = boxes.get(a), two = boxes.get(b);
    if (!one || !two || one.y !== two.y) continue;
    const [left, right] = one.x < two.x ? [one, two] : [two, one];
    const y = left.y + left.height / 2;
    map.lines.append(map.svg("path", { d: `M${left.x + left.width},${y}L${right.x},${y}`, class: "ordine-command tree-marriage" }));
  }
  map.scheduleFit();
}

function openCard(): HTMLElement | null {
  const id = decodeURIComponent(location.hash.slice(1));
  if (!id || id.startsWith("t-")) return null;
  const card = document.getElementById(id);
  return card?.classList.contains("card") ? card : null;
}

function sync(moved: boolean) {
  const card = openCard();
  document.documentElement.classList.toggle("card-open", card != null);
  const back = location.hash.startsWith("#t-") ? location.hash.slice(3) : null;
  draw(card?.id ?? back ?? undefined);
  if (!moved) return;
  if (card) {
    card.focus({ preventScroll: true });
  }
  else if (back) cardOf(back)?.querySelector<HTMLElement>(".ordine-pick")?.focus({ preventScroll: true });
}

function close() {
  const card = openCard();
  if (card) location.hash = `t-${card.id}`;
}

addEventListener("hashchange", () => sync(true));
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !e.defaultPrevented && !e.isComposing && openCard()) {
    e.preventDefault();
    close();
  }
});
let press: { x: number; y: number } | null = null;
const outside = (e: PointerEvent) => {
  const card = openCard();
  if (!card || !(e.target instanceof Element) || card.contains(e.target) || e.target.closest("a[href^='#'], .ordine-node")) return null;
  return card;
};
document.addEventListener("pointerdown", (e) => {
  press = e.isPrimary && outside(e) ? { x: e.clientX, y: e.clientY } : null;
});
document.addEventListener("pointerup", (e) => {
  const from = press;
  press = null;
  if (!from || !outside(e) || Math.hypot(e.clientX - from.x, e.clientY - from.y) >= 10) return;
  close();
  swallowUntil = e.timeStamp + 600;
});
let swallowUntil = 0;
document.addEventListener(
  "click",
  (e) => {
    if (e.timeStamp > swallowUntil) return;
    swallowUntil = 0;
    e.preventDefault();
    e.stopPropagation();
  },
  true,
);
sync(openCard() != null);
