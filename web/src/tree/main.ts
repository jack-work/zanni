import "./tree.css";
import "../look/wear";
import "../../../assets/strati/strati.js";
import "../../../assets/albero/lente.js";
import "../../../assets/albero/albero.js";
import { bootAuth, treesMockAsked, type TreeView } from "./auth";
import { treeFormAsked } from "./form-asked";
import { dimOutside, showChips } from "./chips";
import type { Family } from "./island";
import { layoutInput, TREE_LOOK } from "./families";

const { albero, strati } = globalThis as unknown as { albero: any; strati: any };
const host = document.getElementById("tree-map");
const head = document.querySelector<HTMLElement>(".tree-head");
const island = document.getElementById("tree-data")?.textContent;
let family = island ? (JSON.parse(island) as Family) : null;
const pageFamily = family;
const map =
  host && family
    ? albero.mount(document, {
        label: mapLabel(family.title),
        wholeFit: 0.05,
        fill: true,
        readable: 0.5,
        anchor: () => family?.founder,
        whole: "Whole tree",
        uncut: () => matchMedia("(min-width: 64rem)").matches,
        wholeTip: "Zoom out to show every person.",
        inset: () => ({ top: head?.offsetHeight ?? 0 }),
        onCamera: ({ held }: { held: boolean }) => clearHead(held),
      })
    : null;
let people = new Map((family?.nodes ?? []).map((p) => [p.id, p]));

if (host && family && map) {
  const bar = document.createElement("div");
  bar.className = "ordine-bar";
  const tools = document.createElement("div");
  tools.className = "ordine-tools";
  tools.append(...map.controls);
  const whole = tools.querySelector<HTMLButtonElement>(".ordine-whole");
  if (whole) {
    whole.setAttribute("aria-label", "All: " + (whole.textContent ?? "").toLowerCase());
    whole.replaceChildren(label(whole.textContent ?? "", "tree-long"), label("All", "tree-short"));
  }
  const end = document.createElement("div");
  end.className = "tree-end";
  end.append(fullButton(), schemeButton(), contactButton());
  bar.append(tools, end);
  const stage = document.createElement("div");
  stage.className = "ordine-stage";
  stage.append(map.viewport);
  host.append(bar, stage);
  lay(family);
  showChips(head, family.collections, () => sync(false));
}

function mapLabel(title: string): string {
  return "Family tree of " + title + ". Scroll or drag to pan. Use the buttons or pinch to zoom.";
}

function lay(next: Family): void {
  const input = layoutInput(next.nodes, next.edges, next.couples, TREE_LOOK);
  const laid = strati.layout(input.graph, input.options);
  map.show({
    ...laid,
    nodes: laid.nodes.map((n: { id: string }) => ({ ...n, kind: people.get(n.id)!.kind })),
    groups: [],
    labels: [],
    units: input.units,
  });
}

const view: TreeView = {
  head,
  canonical: true,
  leaveEdit: null,
  pick: null,
  drawn: null,
  repaint(next, cards, sub, fresh = false) {
    if (fresh) {
      fitted = false;
      head?.classList.remove("tree-head-away");
      document.title = next.title;
      map?.viewport.setAttribute("aria-label", mapLabel(next.title));
    }
    family = next;
    people = new Map(next.nodes.map((p) => [p.id, p]));
    lay(next);
    const deck = document.querySelector(".cards");
    deck?.replaceChildren(...cards.map((c) => document.importNode(c, true)));
    const title = head?.querySelector("h1");
    if (title) title.textContent = next.title;
    const line = head?.querySelector(".tree-sub");
    if (line) line.textContent = sub;
    showChips(head, next.collections, () => sync(false));
    sync(false);
  },
  redraw: () => sync(false),
};

const HEAD = { enter: 0, leave: 24, settle: 140 };
let headFrame = 0;
let headTimer = 0;
let headHeld = false;
function clearHead(held: boolean): void {
  headHeld = held;
  if (!head || headFrame) return;
  headFrame = requestAnimationFrame(() => {
    headFrame = 0;
    const room = (head.offsetParent ?? document.body).getBoundingClientRect();
    const top = room.top + head.offsetTop, left = room.left + head.offsetLeft;
    const bottom = top + head.offsetHeight, right = left + head.offsetWidth;
    let clear = Infinity;
    for (const n of document.querySelectorAll(".ordine-node")) {
      const r = n.getBoundingClientRect();
      const apart = Math.max(r.top - bottom, top - r.bottom, r.left - right, left - r.right);
      clear = Math.min(clear, apart);
    }
    const away = head.classList.contains("tree-head-away");
    if (!away && clear < HEAD.enter) {
      head.classList.add("tree-head-away");
    } else if (away && clear > (headHeld ? HEAD.leave : HEAD.enter)) {
      headTimer ||= window.setTimeout(() => {
        headTimer = 0;
        head.classList.remove("tree-head-away");
      }, HEAD.settle);
      return;
    }
    clearTimeout(headTimer);
    headTimer = 0;
  });
}

function label(text: string, cls: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = cls;
  span.textContent = text;
  return span;
}

function fullButton(): HTMLButtonElement {
  const root = document.documentElement;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "z2-btn tree-full";
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("viewBox", "0 0 20 20");
  icon.setAttribute("aria-hidden", "true");
  icon.classList.add("tree-short");
  const corners = document.createElementNS("http://www.w3.org/2000/svg", "path");
  corners.setAttribute("d", "M2 7V2h5M13 2h5v5M18 13v5h-5M7 18H2v-5");
  icon.append(corners);
  const long = label("", "tree-long");
  button.append(long, icon);
  const native = () => document.fullscreenEnabled && !!root.requestFullscreen;
  const on = () => root.classList.contains("tree-full-on");
  const show = () => {
    long.textContent = on() ? "Exit full screen" : "Full screen";
    button.setAttribute("aria-label", long.textContent);
    button.setAttribute("aria-pressed", String(on()));
  };
  const set = (full: boolean) => {
    root.classList.toggle("tree-full-on", full);
    show();
    map?.scheduleFit();
  };
  document.addEventListener("fullscreenchange", () => set(document.fullscreenElement != null));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || !on() || document.fullscreenElement) return;
    if (openCard()) return;
    e.preventDefault();
    set(false);
  });
  button.addEventListener("click", () => {
    if (!native()) return set(!on());
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.requestFullscreen().catch(() => set(!on()));
  });
  show();
  return button;
}

function schemeButton(): HTMLButtonElement {
  const root = document.documentElement;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "z2-btn tree-scheme";
  const show = () => {
    const other = root.dataset.scheme === "light" ? "dark" : "light";
    button.textContent = other === "light" ? "Light" : "Dark";
    button.setAttribute("aria-label", `Switch to the ${other} scheme`);
  };
  button.addEventListener("click", () => {
    root.dataset.scheme = root.dataset.scheme === "light" ? "dark" : "light";
    show();
  });
  show();
  return button;
}

const CONTACT = "https://john.kelliher.info";

function contactButton(): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "z2-btn tree-contact";
  button.setAttribute("aria-label", "Contact");
  button.setAttribute("aria-haspopup", "dialog");
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("viewBox", "0 0 20 20");
  icon.setAttribute("aria-hidden", "true");
  icon.classList.add("tree-short");
  const envelope = document.createElementNS("http://www.w3.org/2000/svg", "path");
  envelope.setAttribute("d", "M2 4h16v12H2zM2 4l8 7 8-7");
  icon.append(envelope);
  button.append(label("Contact", "tree-long"), icon);
  button.addEventListener("click", () => {
    const dialog = contactDialog();
    dialog.addEventListener("close", () => button.focus({ preventScroll: true }), { once: true });
    dialog.showModal();
  });
  return button;
}

let contact: HTMLDialogElement | null = null;
function contactDialog(): HTMLDialogElement {
  if (contact) return contact;
  const dialog = document.createElement("dialog");
  dialog.className = "tree-contact-dialog";
  dialog.setAttribute("aria-labelledby", "tree-contact-title");
  const box = document.createElement("div");
  box.className = "tree-contact-box";
  const head = document.createElement("header");
  head.className = "tree-sheet-head";
  const title = document.createElement("h2");
  title.id = "tree-contact-title";
  title.textContent = "Contact";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "z2-btn tree-contact-close";
  close.textContent = "Close";
  close.addEventListener("click", () => dialog.close());
  head.append(title, close);
  const line = document.createElement("p");
  line.textContent = "Questions, corrections or something to add to the tree?";
  const link = document.createElement("a");
  link.className = "z2-btn z2-btn-primary tree-contact-link";
  link.href = CONTACT;
  link.target = "_blank";
  link.rel = "noopener";
  link.append("Open the contact page", label(" (opens in a new tab)", "tree-vh"));
  box.append(head, line, link);
  dialog.append(box);
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    dialog.close();
  });
  (document.querySelector(".tree") ?? document.body).append(dialog);
  contact = dialog;
  return dialog;
}

const cardOf = (id: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`.ordine-node[data-role="${CSS.escape(id)}"]`);

let fitted = false;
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
          onPick: () => view.pick?.(p.id) || (location.hash = p.id),
          footer: p.footer
            ? {
                text: p.footer,
                label: "Open " + p.title + ": " + p.footer,
                onToggle: () => view.pick?.(p.id) || (location.hash = p.id),
              }
            : null,
        },
        box,
      );
    },
  });
  map.drawLines(picked, strati.mergeSegments);
  dimOutside();
  view.drawn?.();
  if (albero.reframe({ kind: fitted ? "pick" : "show" }) === "fit") map.scheduleFit();
  fitted = true;
}

function hashId(): string {
  try {
    return decodeURIComponent(location.hash.slice(1));
  } catch {
    return "";
  }
}

function openCard(): HTMLElement | null {
  const id = hashId();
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
  } else if (back) {
    cardOf(back)?.querySelector<HTMLElement>(".ordine-pick")?.focus({ preventScroll: true });
  }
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
  if (
    !card ||
    !(e.target instanceof Element) ||
    card.contains(e.target) ||
    e.target.closest("a[href^='#'], .ordine-node, dialog")
  )
    return null;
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
if (map && !treeFormAsked()) void bootAuth(view);
if (map) void bootSwitch();

async function bootSwitch(): Promise<void> {
  const asked = treeFormAsked();
  if (asked) return bootTreeForm(asked);
  const meta = document.querySelector<HTMLMetaElement>('meta[name="tree-index"]');
  const mock = treesMockAsked();
  if (!meta && !mock) return;
  const [{ bootTrees }, { fetchSource }] = await Promise.all([
    import("./switch"),
    import("./trees"),
  ]);
  const params = new URLSearchParams(location.search);
  const source = mock
    ? await (await import("./trees-mock")).treesMock(params.get("trees-fail"))
    : fetchSource;
  await bootTrees(view, { pageTree: mock ? null : meta!.content, family: pageFamily, source });
}

async function bootTreeForm(asked: string): Promise<void> {
  const { bootForm, anonymousDial } = await import("./form");
  if (asked !== "mock") {
    await bootForm(view, { ref: asked, dial: anonymousDial(), label: "the tree form" });
    return;
  }
  const { mockTreeEndpoint } = await import("./form-mock");
  const mock = mockTreeEndpoint();
  const label = "the mock tree form";
  const { line } = await bootForm(view, { ref: mock.ref, dial: mock.dial, label });
  const poke = document.createElement("button");
  poke.type = "button";
  poke.className = "tree-form-poke";
  poke.textContent = "Mock: another editor renames Hollis";
  poke.addEventListener("click", () => void mock.elsewhere());
  line.box.after(poke);
}
