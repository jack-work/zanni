import { LOGIN, type TreeView } from "./auth";
import type { Family } from "./island";
import { paintFamily } from "./paint";
import {
  choose,
  livingDetailOf,
  privacyLine,
  readIndex,
  readTree,
  SignedOut,
  type TreeIndex,
  type TreeSource,
} from "./trees";

interface Page {
  readonly family: Family;
  readonly cards: readonly Element[];
  readonly sub: string;
}

const PARAM = "tree";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

const asked = () => new URLSearchParams(location.search).get(PARAM);

function urlFor(id: string): string {
  const u = new URL(location.href);
  u.searchParams.set(PARAM, id);
  u.hash = "";
  return u.pathname + u.search;
}

function snapshot(family: Family | null): Page | null {
  if (!family) return null;
  const deck = document.querySelector(".cards");
  return {
    family,
    cards: [...(deck?.children ?? [])].map((c) => c.cloneNode(true) as Element),
    sub: document.querySelector(".tree-head .tree-sub")?.textContent ?? "",
  };
}

function reopen(hash: string): void {
  history.replaceState(null, "", location.pathname + location.search);
  location.hash = hash;
}

const LIST_DOWN = "Other trees cannot be shown right now.";
const treeDown = (label: string) => `${label} cannot be shown right now.`;
const SIGNED_OUT = "Your sign-in has run out. ";

function askSignIn(n: HTMLElement): void {
  n.textContent = SIGNED_OUT;
  const a = document.createElement("a");
  a.className = "tree-signin-again";
  a.href = LOGIN(location.href);
  a.textContent = "Sign in again";
  n.append(a);
}

function keepReason(n: HTMLElement, e: unknown): void {
  n.dataset.reason = e instanceof Error ? e.message : String(e);
}

export async function bootTrees(
  view: TreeView,
  opts: { pageTree: string | null; family: Family | null; source: TreeSource },
): Promise<void> {
  const head = view.head;
  if (!head) return;
  const root = document.documentElement;
  const page = snapshot(opts.family);
  const box = el("div", "tree-switch");
  const label = el("label", "tree-switch-label");
  const name = el("span", "tree-switch-name", "Tree");
  const select = el("select", "tree-switch-select");
  label.append(name, select);
  const privacy = el("p", "tree-privacy");
  const notice = el("p", "tree-notice");
  notice.setAttribute("role", "status");
  const failure = el("p", "tree-failure");
  failure.setAttribute("role", "alert");
  box.append(label, privacy, notice);
  head.append(box);
  head.parentElement?.insertBefore(failure, head.nextSibling);
  failure.hidden = true;
  box.hidden = true;

  let index: TreeIndex;
  try {
    index = readIndex(await opts.source.index());
  } catch (e) {
    box.hidden = false;
    label.hidden = true;
    if (e instanceof SignedOut) askSignIn(notice);
    else notice.textContent = LIST_DOWN;
    keepReason(notice, e);
    return;
  }

  for (const t of index.trees) {
    const o = document.createElement("option");
    o.value = t.id;
    o.textContent = t.label;
    select.append(o);
  }
  box.hidden = false;

  let token = 0;
  let shown: string | null = null;

  const fail = (why: string, e: unknown) => {
    root.classList.add("tree-failed");
    if (e instanceof SignedOut) askSignIn(failure);
    else failure.textContent = why;
    keepReason(failure, e);
    failure.hidden = false;
  };
  const clearFail = () => {
    root.classList.remove("tree-failed");
    failure.hidden = true;
    failure.textContent = "";
    delete failure.dataset.reason;
  };

  let first = true;

  async function show(id: string | null, push: boolean): Promise<void> {
    const mine = ++token;
    const choice = choose(index, id);
    const tree = choice.tree;
    if (push) history.pushState(null, "", urlFor(tree.id));
    else if (choice.replace) history.replaceState(null, "", urlFor(tree.id));
    select.value = tree.id;
    privacy.textContent = privacyLine(tree.privacy);
    notice.textContent = choice.notice ?? "";
    root.toggleAttribute("data-tree-readonly", tree.id !== opts.pageTree || !tree.editable);
    const canonical = tree.id === opts.pageTree && page != null;
    view.canonical = canonical;
    box.removeAttribute("aria-busy");
    const fresh = !first;
    first = false;
    if (tree.id === shown) return;
    if (!canonical && root.classList.contains("tree-editing")) await view.leaveEdit?.();
    if (mine !== token) return;
    if (location.hash && fresh) {
      history.replaceState(null, "", location.pathname + location.search);
    }
    if (canonical && page) {
      clearFail();
      shown = tree.id;
      view.repaint(page.family, page.cards, page.sub, true);
      return;
    }
    box.setAttribute("aria-busy", "true");
    try {
      const doc = await readTree(await opts.source.data(tree.data), tree);
      if (mine !== token) return;
      clearFail();
      shown = tree.id;
      paintFamily(view, doc, null, livingDetailOf(tree.privacy), true);
      if (!fresh && location.hash) reopen(location.hash);
    } catch (e) {
      if (mine !== token) return;
      shown = null;
      const h1 = head?.querySelector("h1");
      if (h1) h1.textContent = tree.label;
      document.title = tree.label;
      fail(treeDown(tree.label), e);
    } finally {
      if (mine === token) box.removeAttribute("aria-busy");
    }
  }

  select.addEventListener("change", () => {
    if (root.classList.contains("tree-editing")) {
      select.value = shown ?? index.default;
      notice.textContent = "Finish editing before switching trees.";
      return;
    }
    void show(select.value, true);
  });
  addEventListener("popstate", () => void show(asked(), false));
  shown = opts.pageTree && page ? opts.pageTree : null;
  await show(asked(), false);
}
