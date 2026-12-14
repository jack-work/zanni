import { httpDoor } from "./edit/door";
import type { Door, Probe } from "./edit/model";
import type { Family } from "./island";

export interface TreeView {
  readonly head: HTMLElement | null;
  pick: ((id: string) => boolean) | null;
  drawn: (() => void) | null;
  repaint(next: Family, cards: readonly Element[], sub: string, fresh?: boolean): void;
  canonical: boolean;
  leaveEdit: (() => Promise<void>) | null;
  redraw(): void;
}

const MOCK_HOSTS = /^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.kelliher\.dev)$/;
const EDITING = "tree-editing";

export const LOGIN = (back: string) =>
  `https://login.kelliher.info/?rd=${encodeURIComponent(back)}`;
export const LOGOUT = (back: string) =>
  `https://login.kelliher.info/logout?rd=${encodeURIComponent(back)}`;

export function mockAsked(loc: Location = location): boolean {
  return (
    new URLSearchParams(loc.search).get("edit") === "mock" &&
    (loc.protocol === "file:" || MOCK_HOSTS.test(loc.hostname))
  );
}

export function treesMockAsked(loc: Location = location): boolean {
  return (
    new URLSearchParams(loc.search).get("trees") === "mock" &&
    (loc.protocol === "file:" || MOCK_HOSTS.test(loc.hostname))
  );
}

async function doorFor(): Promise<Door | null> {
  if (mockAsked()) return (await import("./edit/mock-page")).pageMock();
  const meta = document.querySelector<HTMLMetaElement>('meta[name="tree-edit-base"]');
  if (!meta) return null;
  const base = meta.content === "/" ? "" : meta.content;
  return httpDoor({ base, login: LOGIN, logout: LOGOUT, here: () => location.href });
}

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

export function authControl(probe: Probe, onEdit: (on: boolean) => void): HTMLElement | null {
  if (probe.state === "absent") return null;
  const box = el("div", "tree-auth");
  if (probe.state === "out") {
    const a = el("a", "tree-signin", "Sign in");
    a.href = probe.login;
    box.append(a);
    return box;
  }
  const who = el("details", "tree-who");
  const shown = probe.me.name ?? probe.me.user ?? "Signed in";
  const name = el("summary", "tree-user", shown);
  name.setAttribute("aria-label", probe.me.user ? `Signed in as ${shown}` : "Signed in");
  const out = el("a", "tree-signout", "Sign out");
  out.href = probe.logout;
  who.append(name, out);
  box.append(who);
  if (probe.me.editor) {
    const edit = el("button", "z2-btn tree-edit-toggle", "Edit");
    edit.type = "button";
    edit.setAttribute("aria-pressed", "false");
    edit.addEventListener("click", () => onEdit(edit.getAttribute("aria-pressed") !== "true"));
    box.append(edit);
  }
  return box;
}

export function showEditing(on: boolean): void {
  const toggle = document.querySelector<HTMLButtonElement>(".tree-edit-toggle");
  if (toggle) {
    toggle.textContent = on ? "Done" : "Edit";
    toggle.setAttribute("aria-pressed", String(on));
  }
  document.documentElement.classList.toggle("tree-editing", on);
  if (on) sessionStorage.setItem(EDITING, "1");
  else sessionStorage.removeItem(EDITING);
}

export async function bootAuth(view: TreeView): Promise<void> {
  const door = await doorFor();
  if (!door) return;
  const probe = await door.me();
  let bundle: Promise<typeof import("./edit/editor")> | null = null;
  const load = () => (bundle ??= import("./edit/editor"));
  const control = authControl(probe, (on) => {
    void load().then((m) => (on ? m.enter(view, door, probe) : m.leave(view)));
  });
  if (!control || !view.head) return;
  view.leaveEdit = async () => (await load()).leave(view);
  view.head.append(control);
  document.documentElement.classList.add("tree-signed-" + probe.state);
  const editor = probe.state === "in" && probe.me.editor;
  if (door.name === "mock" && editor) await (await load()).paint(view, door);
  if (editor && sessionStorage.getItem(EDITING)) await (await load()).enter(view, door, probe);
}
