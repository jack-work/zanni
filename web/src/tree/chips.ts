import type { Collection } from "./island";

let chosen: Set<string> | null = null;

export function showChips(
  head: HTMLElement | null,
  collections: readonly Collection[] | undefined,
  redraw: () => void,
): void {
  head?.querySelector(".tree-chips")?.remove();
  chosen = null;
  if (!head || !collections?.length) return;
  const box = document.createElement("div");
  box.className = "tree-chips";
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "Collections");
  for (const c of collections) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "tree-chip";
    chip.textContent = c.title;
    chip.dataset.kind = c.kind;
    chip.setAttribute("aria-pressed", "false");
    chip.addEventListener("click", () => {
      const on = chip.getAttribute("aria-pressed") !== "true";
      for (const other of box.querySelectorAll(".tree-chip"))
        other.setAttribute("aria-pressed", "false");
      chip.setAttribute("aria-pressed", String(on));
      chosen = on ? new Set(c.members) : null;
      redraw();
    });
    box.append(chip);
  }
  head.querySelector(".tree-sub")?.after(box);
}

export function dimOutside(): void {
  for (const node of document.querySelectorAll<HTMLElement>(".ordine-node"))
    node.classList.toggle("tree-dim", chosen != null && !chosen.has(node.dataset.role ?? ""));
}
