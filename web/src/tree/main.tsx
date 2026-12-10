import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./tree.css";
import { layered, type Fitted, type LayeredCell, type LayeredEdge, type LayeredNode } from "../layered/layout";
import type { Box } from "../layered/route";
import { plainNode, Stage, type NodeParts } from "../layered/stage";

interface Family {
  readonly label: string;
  readonly founder: string;
  readonly nodes: readonly LayeredNode[];
  readonly edges: readonly LayeredEdge[];
  readonly cells: readonly LayeredCell[];
}

const NODE_HEIGHT = 50;
const KINDS = { child: { arrow: false }, union: { arrow: false } } as const;

const root = document.getElementById("tree-root");

function openCard(): HTMLElement | null {
  const id = decodeURIComponent(location.hash.slice(1));
  if (!id || id.startsWith("t-")) return null;
  const card = document.getElementById(id);
  return card?.classList.contains("card") ? card : null;
}

const pickedId = (): string | undefined => {
  const id = decodeURIComponent(location.hash.slice(1));
  return id.startsWith("t-") ? id.slice(2) : openCard()?.id;
};

function personNode(n: LayeredNode, box: Box, text: Fitted, ids: NodeParts) {
  if (n.sub) return plainNode(n, box, text, ids);
  return (
    <>
      <title>{n.label}</title>
      <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={9} />
      <text id={ids.label} className="og-label" x={box.x + box.w / 2} y={box.y + box.h / 2 + 5} textAnchor="middle">
        {text.label}
      </text>
    </>
  );
}

function Tree({ data }: { data: Family }) {
  const layout = useMemo(() => layered(data, { height: () => NODE_HEIGHT }), [data]);
  const [picked, setPicked] = useState(pickedId);
  useEffect(() => {
    const follow = (): void => setPicked(pickedId());
    addEventListener("hashchange", follow);
    return () => removeEventListener("hashchange", follow);
  }, []);
  const select = (id: string | undefined): void => {
    if (id) location.hash = id;
    else if (picked) location.hash = "";
  };
  return <Stage graph={data} layout={layout} kinds={KINDS} label={"Family tree of " + data.label} centre={data.founder} phoneFloor={1} selected={picked} dir="both" anim={false} onSelect={select} node={personNode} />;
}

const island = document.getElementById("tree-data")?.textContent;
const mount = document.getElementById("tree-canvas");
if (island && mount) createRoot(mount).render(<Tree data={JSON.parse(island) as Family} />);

function markPath(id: string | null) {
  root?.querySelectorAll(".on-path, .is-sel").forEach((el) => el.classList.remove("on-path", "is-sel"));
  if (!id) return;
  const node = document.getElementById(`t-${id}`);
  if (!node) return;
  node.classList.add("is-sel");
  for (let li = node.closest("li.kin"); li; li = li.parentElement?.closest("li.kin") ?? null) li.classList.add("on-path");
}

const boxOf = (id: string): SVGGElement | null => document.querySelector<SVGGElement>(`[data-node="${CSS.escape(id)}"]`);

function above(id: string): void {
  const box = boxOf(id);
  const stage = box?.closest<HTMLElement>(".og-stage");
  if (!box || !stage) return;
  const bar = document.querySelector(".ord-bar")?.getBoundingClientRect().bottom ?? 0;
  scrollBy(0, stage.getBoundingClientRect().top - bar - 8);
  const view = stage.getBoundingClientRect();
  const card = document.getElementById(id)?.getBoundingClientRect();
  const right = card && card.top < view.bottom && card.left > view.left ? Math.min(view.right, card.left) : view.right;
  const at = box.getBoundingClientRect();
  stage.scrollTop += at.top - view.top - 24;
  stage.scrollLeft += at.left + at.width / 2 - (view.left + right) / 2;
}

function sync(moved: boolean) {
  const card = openCard();
  document.documentElement.classList.toggle("card-open", card != null);
  const back = location.hash.startsWith("#t-") ? location.hash.slice(3) : null;
  markPath(card?.id ?? back);
  if (!moved) return;
  if (card) {
    card.focus({ preventScroll: true });
    requestAnimationFrame(() => requestAnimationFrame(() => above(card.id)));
  }
  else if (back) document.getElementById(`t-${back}`)?.focus({ preventScroll: true });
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
  if (!card || !(e.target instanceof Element) || card.contains(e.target) || e.target.closest("a[href^='#'], [data-node]")) return null;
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
