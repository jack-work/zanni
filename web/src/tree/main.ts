import "./tree.css";

const root = document.getElementById("tree-root");

function openCard(): HTMLElement | null {
  const id = decodeURIComponent(location.hash.slice(1));
  if (!id || id.startsWith("t-")) return null;
  const card = document.getElementById(id);
  return card?.classList.contains("card") ? card : null;
}

function markPath(id: string | null) {
  root?.querySelectorAll(".on-path, .is-sel").forEach((el) => el.classList.remove("on-path", "is-sel"));
  if (!id) return;
  const node = document.getElementById(`t-${id}`);
  if (!node) return;
  node.classList.add("is-sel");
  for (let li = node.closest("li.kin"); li; li = li.parentElement?.closest("li.kin") ?? null) li.classList.add("on-path");
}

function sync(moved: boolean) {
  const card = openCard();
  document.documentElement.classList.toggle("card-open", card != null);
  const back = location.hash.startsWith("#t-") ? location.hash.slice(3) : null;
  markPath(card?.id ?? back);
  if (!moved) return;
  if (card) {
    const node = document.getElementById(`t-${card.id}`);
    if (node) scrollTo({ top: scrollY + node.getBoundingClientRect().top - 96, left: scrollX });
    card.focus({ preventScroll: true });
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
  if (!card || !(e.target instanceof Element) || card.contains(e.target) || e.target.closest("a[href^='#']")) return null;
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
