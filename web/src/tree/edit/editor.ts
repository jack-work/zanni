import { renderSite } from "../../../../bin/tree-site.mjs";
import { showEditing, type TreeView } from "../auth";
import { apply } from "./apply";
import { readFailure } from "./door";
import type {
  Answer,
  Cite,
  CollectionKind,
  Commit,
  Door,
  Edit,
  Join,
  Me,
  Names,
  Person,
  Probe,
  Reason,
  Status,
  TreeDoc,
  Union,
} from "./model";
import { NAME_FIELDS } from "./model";

interface Session {
  view: TreeView;
  door: Door;
  me: Me | null;
  head: string;
  doc: TreeDoc;
  ids: Map<string, string>;
  back: Map<string, string>;
  title: string | null;
  picking: Picking | null;
}

interface Picking {
  kind: CollectionKind;
  chosen: string[];
  changed(): void;
}

let s: Session | null = null;
let strip: HTMLElement | null = null;
let sheet: HTMLElement | null = null;
let stripSize: ResizeObserver | null = null;
const HINT = "Tap a person to edit them.";

const short = (sha: string) => sha.slice(0, 7);
const CLOSED = "Editing is not open yet: you can look around, but not save.";
const writable = () => s?.me?.writes !== false;
const today = () => new Date().toISOString().slice(0, 10);

type Kid = string | Node | null | false | undefined;
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...kids: Kid[]
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = String(v);
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v as EventListener);
    else if (k in n && k !== "list") (n as unknown as Record<string, unknown>)[k] = v;
    else n.setAttribute(k, String(v));
  }
  for (const kid of kids) if (kid != null && kid !== false) n.append(kid);
  return n;
}

const button = (text: string, onclick: () => void, cls = "z2-btn") =>
  h("button", { type: "button", class: cls, onclick }, text);

function render(session: Session): void {
  const site = renderSite(session.doc, {
    asOf: new Date().getFullYear(),
    livingDetail: true,
    title: session.title,
  });
  session.ids = site.ids;
  session.back = new Map([...site.ids].map(([id, k]) => [k, id]));
  const parsed = new DOMParser().parseFromString(site.body, "text/html");
  session.view.repaint(
    { title: site.title, ...site.map, collections: site.collections },
    [...(parsed.querySelector(".cards")?.children ?? [])],
    parsed.querySelector(".tree-sub")?.textContent ?? "",
  );
}

async function load(view: TreeView, door: Door, me: Me | null): Promise<Session> {
  const { head, doc } = await door.tree();
  const title = door.name === "mock" ? null : (view.head?.querySelector("h1")?.textContent ?? null);
  s = { view, door, me, head, doc, ids: new Map(), back: new Map(), title, picking: null };
  render(s);
  return s;
}

export async function paint(view: TreeView, door: Door): Promise<void> {
  if (!s) await load(view, door, null);
}

export async function enter(view: TreeView, door: Door, probe: Probe): Promise<void> {
  if (probe.state !== "in" || !probe.me.editor) return;
  let session: Session;
  try {
    session = s ?? (await load(view, door, probe.me));
  } catch (e) {
    showEditing(false);
    view.head?.querySelector(".tree-auth")?.setAttribute("title", readFailure(e));
    const said = h("p", { class: "tree-auth-said", role: "alert" }, readFailure(e));
    view.head?.querySelector(".tree-auth-said")?.remove();
    view.head?.querySelector(".tree-auth")?.append(said);
    return;
  }
  session.me = probe.me;
  showEditing(true);
  view.pick = pick;
  view.drawn = decorate;
  if (!strip) {
    strip = makeStrip();
    const root = document.querySelector(".tree");
    root?.insertBefore(strip, root.querySelector(".tree-map"));
    const measured = strip;
    stripSize = new ResizeObserver(() =>
      document.documentElement.style.setProperty("--tree-strip-h", `${measured.offsetHeight}px`),
    );
    stripSize.observe(measured);
  }
  updateStrip(writable() ? HINT : CLOSED);
  view.redraw();
}

export function leave(view: TreeView): void {
  polling++;
  closeSheet();
  stripSize?.disconnect();
  stripSize = null;
  strip?.remove();
  strip = null;
  document.documentElement.style.removeProperty("--tree-strip-h");
  showEditing(false);
  view.pick = null;
  view.drawn = null;
  view.redraw();
}

function makeStrip(): HTMLElement {
  return h(
    "div",
    { class: "tree-strip", role: "region", "aria-label": "Editing" },
    h(
      "p",
      { class: "tree-strip-head" },
      "Editing · master at ",
      h("code", { class: "tree-strip-sha" }),
    ),
    h("p", { class: "tree-strip-note", role: "status", "aria-live": "polite" }),
    h(
      "div",
      { class: "tree-strip-tools" },
      button("History", () => void openHistory(), "z2-btn tree-strip-history"),
      button("New person", () => openPerson(null), "z2-btn tree-strip-person"),
      button("New collection", () => openCollection(), "z2-btn tree-strip-collection"),
    ),
  );
}

function updateStrip(note?: string): void {
  if (!strip || !s) return;
  strip.querySelector(".tree-strip-sha")!.textContent = short(s.head);
  if (note !== undefined) strip.querySelector(".tree-strip-note")!.textContent = note;
}

function pick(k: string): boolean {
  if (!s) return false;
  const id = s.back.get(k);
  if (!id) return false;
  if (s.picking) {
    const p = s.picking;
    if (p.kind === "branch") p.chosen = [id];
    else p.chosen = p.chosen.includes(id) ? p.chosen.filter((x) => x !== id) : [...p.chosen, id];
    p.changed();
    decorate();
    return true;
  }
  openPerson(id);
  return true;
}

function decorate(): void {
  if (!s) return;
  const chosen = new Set((s.picking?.chosen ?? []).map((id) => s!.ids.get(id)));
  for (const node of document.querySelectorAll<HTMLElement>(".ordine-node")) {
    const on = chosen.has(node.dataset.role);
    node.classList.toggle("tree-chosen", on);
    node.classList.toggle("tree-editable", true);
    if (s.picking) node.querySelector(".ordine-pick")?.setAttribute("aria-pressed", String(on));
  }
}

function closeSheet(): void {
  sheet?.remove();
  sheet = null;
  if (s?.picking) {
    s.picking = null;
    document.documentElement.classList.remove("tree-picking");
    decorate();
  }
}

function openSheet(title: string, cls: string, ...body: Kid[]): HTMLElement {
  closeSheet();
  sheet = h(
    "section",
    { class: `tree-sheet ${cls}`, role: "dialog", "aria-label": title },
    h(
      "header",
      { class: "tree-sheet-head" },
      h("h2", {}, title),
      button("Cancel", closeSheet, "z2-btn tree-sheet-close"),
    ),
    ...body,
  );
  document.querySelector(".tree")?.append(sheet);
  sheet
    .querySelector<HTMLElement>("input, textarea, select, button:not(.tree-sheet-close)")
    ?.focus({
      preventScroll: true,
    });
  return sheet;
}

const person = (id: string): Person | undefined => s?.doc.people.find((p) => p.id === id);
const nameOf = (id: string): string => person(id)?.name || id;
const names = (ids: readonly string[]): string => ids.map(nameOf).join(" and ") || "nobody";

function field(label: string, name: string, value: string | null | undefined): HTMLLabelElement {
  return h(
    "label",
    { class: "tree-field" },
    h("span", {}, label),
    h("input", { name, value: value ?? "", autocomplete: "off", spellcheck: false }),
  );
}

interface SourcePicker {
  node: HTMLElement;
  cite(): Cite | null;
}

function sourcePicker(changed: () => void, initial: Cite | null = null): SourcePicker {
  const group = `src-${Math.random().toString(36).slice(2, 8)}`;
  const radio = (value: string, text: string) =>
    h(
      "label",
      { class: "tree-choice" },
      h("input", {
        type: "radio",
        name: group,
        value,
        checked: value === chosen,
        onchange: () => (sync(), changed()),
      }),
      h("span", {}, text),
    );
  const existing = h(
    "select",
    { name: "source", onchange: changed },
    ...s!.doc.sources.map((x) =>
      h("option", { value: x.id }, `${x.id} · ${x.kind}${x.ref ? ` · ${x.ref}` : ""}`),
    ),
  );
  const kind = field("Kind", "kind", "");
  const where = field("Where it is", "ref", "");
  const note = field("Note", "note", "");
  for (const f of [kind, where, note]) f.addEventListener("input", changed);
  const known = h("p", { class: "tree-known" });
  const chosen =
    initial == null
      ? null
      : "known" in initial
        ? "known"
        : "source" in initial
          ? "existing"
          : "new";
  if (initial && "source" in initial) existing.value = initial.source;
  if (initial && "create" in initial) {
    kind.querySelector("input")!.value = initial.create.kind;
    where.querySelector("input")!.value = initial.create.ref;
    note.querySelector("input")!.value = initial.create.note ?? "";
  }
  const extra = h("div", { class: "tree-source-extra" });
  const value = () => node.querySelector<HTMLInputElement>(`input[name="${group}"]:checked`)?.value;
  const sync = () => {
    const v = value();
    extra.replaceChildren(
      ...(v === "known"
        ? [known]
        : v === "existing"
          ? [existing]
          : v === "new"
            ? [kind, where, note]
            : []),
    );
    known.textContent = `Cited as family knowledge, ${s?.me?.user ?? ""}, ${today()}`;
  };
  const node = h(
    "fieldset",
    { class: "tree-source" },
    h("legend", {}, "Source for this change ", h("em", {}, "required")),
    h(
      "div",
      { class: "tree-choices" },
      radio("known", "Known to me"),
      s!.doc.sources.length ? radio("existing", "Existing source") : null,
      radio("new", "New source"),
    ),
    extra,
  );
  sync();
  return {
    node,
    cite: () => {
      const v = value();
      if (v === "known") return { known: true };
      if (v === "existing" && existing.value) return { source: existing.value };
      if (v === "new") {
        const k = kind.querySelector("input")!.value.trim();
        const r = where.querySelector("input")!.value.trim();
        const n = note.querySelector("input")!.value.trim();
        if (!k || !r) return null;
        return { create: { kind: k, ref: r, ...(n ? { note: n } : {}) } };
      }
      return null;
    },
  };
}

interface Form {
  diff: HTMLElement;
  refusal: HTMLElement;
  save: HTMLButtonElement;
  node: HTMLElement;
  refresh(): void;
  moved?: (answer: Answer) => void;
}

function form(build: () => Edit | null, onFix: (fix: Names) => void, ...body: Kid[]): Form {
  const diff = h("p", { class: "tree-diff", "aria-live": "polite" });
  const refusal = h("div", { class: "tree-refusal", role: "alert" });
  const save = h("button", { type: "submit", class: "z2-btn tree-save", disabled: true }, "Save");
  const refresh = () => {
    const edit = build();
    if (!edit || !s) {
      diff.textContent = "";
      save.disabled = true;
      return;
    }
    const preview = apply(s.doc, edit, { user: s.me?.user ?? "", date: today() });
    diff.textContent = preview.reasons.length ? preview.reasons[0]!.message : preview.diff;
    save.disabled = !writable();
  };
  const node = h(
    "form",
    {
      class: "tree-form",
      onsubmit: (e: Event) => {
        e.preventDefault();
        const edit = build();
        if (edit) void submit(edit, f, onFix);
      },
      oninput: refresh,
      onchange: refresh,
    },
    ...body,
    refusal,
    h("div", { class: "tree-form-foot" }, diff, save),
  );
  const f: Form = { diff, refusal, save, node, refresh };
  return f;
}

function reasonItem(r: Reason, onFix?: (fix: Names) => void): HTMLElement {
  return h(
    "li",
    { class: "tree-reason", "data-rule": r.rule },
    r.message,
    r.fix && onFix
      ? button(
          "Fix: " +
            Object.entries(r.fix)
              .map(([k, v]) => `${k} → ${v}`)
              .join(", "),
          () => onFix(r.fix!),
          "z2-btn tree-fix",
        )
      : null,
  );
}

function showRefusal(f: Form, answer: Answer, onFix: (fix: Names) => void): void {
  if (answer.ok) return;
  const fixed = (fix: Names) => (onFix(fix), f.refusal.replaceChildren(), f.refresh());
  f.refusal.replaceChildren(
    h("p", { class: "tree-refusal-head" }, "Not saved. Nothing was committed."),
    h("ul", {}, ...answer.reasons.map((r) => reasonItem(r, fixed))),
  );
  f.refusal.scrollIntoView?.({ block: "nearest" });
}

async function reload(): Promise<boolean> {
  if (!s) return false;
  try {
    const { head, doc } = await s.door.tree();
    s.head = head;
    s.doc = doc;
  } catch (e) {
    updateStrip(`The tree could not be reloaded: ${readFailure(e)}`);
    return false;
  }
  render(s);
  updateStrip();
  return true;
}

async function submit(edit: Edit, f: Form, onFix: (fix: Names) => void): Promise<void> {
  if (!s) return;
  f.save.disabled = true;
  f.refusal.replaceChildren();
  updateStrip("Saving…");
  const answer = await s.door.write(s.head, edit);
  if (answer.ok) {
    closeSheet();
    if (await reload()) published(answer.sha);
    else updateStrip(`Saved ${short(answer.sha)}, but the tree could not be reloaded.`);
    return;
  }
  updateStrip(HINT);
  if (answer.reasons.some((r) => r.rule === "moved")) {
    await reload();
    if (f.moved) return f.moved(answer);
  }
  showRefusal(f, answer, onFix);
  f.save.disabled = false;
}

let polling = 0;

function published(sha: string): void {
  watch(sha, ++polling, 0);
}

function watch(sha: string, mine: number, tries: number): void {
  if (!s || mine !== polling) return;
  updateStrip(`Saved ${short(sha)} · publishing…`);
  void s.door.status().then(
    (st) => {
      if (mine !== polling) return;
      if (st.rendered === sha) return updateStrip(`Saved ${short(sha)}. Live.`);
      if (st.refusal)
        return updateStrip(
          `Saved ${short(sha)}, but the public page still shows ` +
            `${short(st.rendered ?? "an older version")}: ${st.refusal}`,
        );
      if (tries < 20) setTimeout(() => watch(sha, mine, tries + 1), 1000);
      else updateStrip(`Saved ${short(sha)}. The public page has not caught up yet.`);
    },
    (e: unknown) => mine === polling && updateStrip(`Saved ${short(sha)}. ${readFailure(e)}`),
  );
}

function namesOf(root: HTMLElement): Names {
  const out: Names = {};
  for (const f of NAME_FIELDS) {
    const input = root.querySelector<HTMLInputElement>(`input[name="${f}"]`);
    if (input) out[f] = input.value.trim() || null;
  }
  return out;
}

function fillNames(root: HTMLElement, fix: Names): void {
  for (const [k, v] of Object.entries(fix)) {
    const input = root.querySelector<HTMLInputElement>(`input[name="${k}"]`);
    if (input) input.value = v ?? "";
  }
}

const nameFields = (p: Person | null) =>
  h(
    "div",
    { class: "tree-names" },
    field("Given", "given", p?.given),
    field("Middle", "middle", p?.middle),
    field("Family", "family", p?.family),
    field("Maiden", "maiden", p?.maiden),
    field("Nickname", "nickname", p?.nickname),
  );

interface Carry {
  names?: Names;
  cite: Cite | null;
  answer: Answer;
}

function openPerson(id: string | null, join?: Join, carry?: Carry): void {
  if (!s) return;
  if (id === null) return openNewPerson(join ?? null);
  const p = person(id);
  if (!p) return;
  const tabs: [string, () => HTMLElement][] = [
    ["Names", () => namesTab(p, carry)],
    ["Note", () => noteTab(p)],
    ["Family", () => familyTab(p)],
  ];
  const body = h("div", { class: "tree-tab-body" });
  const bar = h("div", { class: "tree-tabs", role: "tablist" });
  const show = (i: number) => {
    for (const [j, b] of [...bar.children].entries())
      b.setAttribute("aria-selected", String(i === j));
    body.replaceChildren(tabs[i]![1]());
  };
  tabs.forEach(([name], i) =>
    bar.append(
      h("button", { type: "button", role: "tab", class: "tree-tab", onclick: () => show(i) }, name),
    ),
  );
  openSheet(p.name || p.id, "tree-sheet-person", bar, body);
  show(0);
  sheet?.querySelector<HTMLElement>("input")?.focus({ preventScroll: true });
}

function namesTab(p: Person, carry?: Carry): HTMLElement {
  const fields = nameFields(p);
  if (carry?.names) fillNames(fields, carry.names);
  const opened = Object.fromEntries(NAME_FIELDS.map((k) => [k, p[k] ?? null])) as Names;
  const typed = (): Names =>
    Object.fromEntries(
      Object.entries(namesOf(fields)).filter(([k, v]) => v !== opened[k as keyof Names]),
    ) as Names;
  const source = sourcePicker(() => f.refresh(), carry?.cite ?? null);
  const build = (): Edit | null => {
    const cite = source.cite();
    const set = typed();
    return cite && Object.keys(set).length
      ? { on: "person", op: "change", id: p.id, set, cite }
      : null;
  };
  const onFix = (fix: Names) => fillNames(fields, fix);
  const f = form(build, onFix, fields, source.node);
  f.moved = (answer) =>
    openPerson(p.id, undefined, { names: typed(), cite: source.cite(), answer });
  if (carry) queueMicrotask(() => (showRefusal(f, carry.answer, onFix), f.refresh()));
  return f.node;
}

const kindsOf = (ids: readonly string[]) =>
  ids.map((id) => s!.doc.sources.find((x) => x.id === id)?.kind ?? id);

function notesOf(p: Person): HTMLElement {
  if (!p.notes || (Array.isArray(p.notes) && !p.notes.length))
    return h("p", { class: "tree-cited" }, "No notes yet.");
  if (Array.isArray(p.notes))
    return h(
      "div",
      { class: "tree-notes" },
      ...p.notes.map((n) =>
        h(
          "div",
          { class: "tree-note" },
          h("p", {}, n.text),
          h(
            "p",
            { class: "tree-cited" },
            [
              n.cites?.length ? `cited: ${kindsOf(n.cites).join(", ")}` : null,
              n.by && n.date ? `${n.by}, ${n.date}` : (n.by ?? n.date ?? null),
            ]
              .filter(Boolean)
              .join(" · "),
          ),
        ),
      ),
    );
  const kinds = kindsOf(p.cites?.notes ?? []);
  return h(
    "div",
    { class: "tree-notes" },
    ...p.notes.split(/\n\n+/).map((t) => h("p", {}, t)),
    kinds.length ? h("p", { class: "tree-cited" }, `cited: ${kinds.join(", ")}`) : null,
  );
}

function noteTab(p: Person): HTMLElement {
  const text = h("textarea", {
    name: "note",
    rows: 3,
    placeholder: "What you know, in a sentence or two",
  });
  const source = sourcePicker(() => f.refresh());
  const build = (): Edit | null => {
    const cite = source.cite();
    return cite && text.value.trim()
      ? { on: "person", op: "note", id: p.id, text: text.value, cite }
      : null;
  };
  const f = form(
    build,
    () => {},
    notesOf(p),
    h("label", { class: "tree-field" }, h("span", {}, "Add a note"), text),
    source.node,
  );
  return f.node;
}

function familyTab(p: Person): HTMLElement {
  const doc = s!.doc;
  const asPartner = doc.unions.filter((u) => u.partners.includes(p.id));
  const asChild = doc.unions.find((u) => u.children.includes(p.id));
  const row = (u: Union, text: string) =>
    h(
      "li",
      { class: "tree-union" },
      h("span", {}, text),
      button(`Edit ${u.id}`, () => openUnion(u.id), "z2-btn tree-union-edit"),
    );
  const remove = h("div", { class: "tree-remove" });
  const named = [
    ...doc.unions
      .filter((u) => u.partners.includes(p.id) || u.children.includes(p.id))
      .map((u) => u.id),
    ...(doc.collections ?? [])
      .filter((c) => c.members?.includes(p.id) || c.root === p.id)
      .map((c) => c.id),
  ];
  const f = form(
    () => ({ on: "person", op: "remove", id: p.id, cascade: true }),
    () => {},
  );
  f.save.textContent = `Remove ${p.name || p.id}`;
  f.save.classList.add("tree-danger");
  remove.append(
    h(
      "p",
      {},
      `Removing ${p.name || p.id} ` +
        (named.length ? `also takes them out of ${named.join(", ")}.` : "touches nothing else."),
    ),
    f.node,
  );
  f.refresh();
  return h(
    "div",
    { class: "tree-family" },
    h(
      "ul",
      {},
      asChild ? row(asChild, `Child of ${names(asChild.partners)} (${asChild.id})`) : null,
      ...asPartner.map((u) =>
        row(
          u,
          `Partner in ${u.id} with ${names(u.partners.filter((x) => x !== p.id))}` +
            (u.children.length ? `; children ${names(u.children)}` : "; no children"),
        ),
      ),
    ),
    h(
      "div",
      { class: "tree-family-tools" },
      ...asPartner.map((u) =>
        button(
          `Add a child to ${u.id}`,
          () => openPerson(null, { childOf: u.id }),
          "z2-btn tree-add-child",
        ),
      ),
      button(
        "Add a partner",
        () => openPerson(null, { partnerOf: p.id }),
        "z2-btn tree-add-partner",
      ),
      !asChild || asChild.partners.length < 2
        ? button(
            "Add a parent",
            () => openPerson(null, { parentOf: p.id }),
            "z2-btn tree-add-parent",
          )
        : null,
    ),
    remove,
  );
}

function openNewPerson(join: Join | null): void {
  const fields = nameFields(null);
  const choose = h(
    "select",
    { name: "join" },
    h("option", { value: "" }, "(none chosen)"),
    ...s!.doc.unions.map((u) =>
      h("option", { value: `child:${u.id}` }, `Child of ${names(u.partners)} (${u.id})`),
    ),
    ...s!.doc.people.map((p) =>
      h("option", { value: `partner:${p.id}` }, `Partner of ${p.name || p.id}`),
    ),
    ...s!.doc.people
      .filter(
        (p) => (s!.doc.unions.find((u) => u.children.includes(p.id))?.partners.length ?? 0) < 2,
      )
      .map((p) => h("option", { value: `parent:${p.id}` }, `Parent of ${p.name || p.id}`)),
  );
  if (join)
    choose.value =
      "childOf" in join
        ? `child:${join.childOf}`
        : "partnerOf" in join
          ? `partner:${join.partnerOf}`
          : `parent:${join.parentOf}`;
  const source = sourcePicker(() => f.refresh());
  const build = (): Edit | null => {
    const cite = source.cite();
    if (!cite) return null;
    const [how, id] = choose.value.split(":");
    const to: Join | null =
      how === "child"
        ? { childOf: id! }
        : how === "partner"
          ? { partnerOf: id! }
          : how === "parent"
            ? { parentOf: id! }
            : null;
    return { on: "person", op: "create", names: namesOf(fields), join: to, cite };
  };
  const f = form(
    build,
    (fix) => fillNames(fields, fix),
    fields,
    h("label", { class: "tree-field" }, h("span", {}, "Joined to the tree as"), choose),
    source.node,
  );
  openSheet("New person", "tree-sheet-new", f.node);
}

interface Delta {
  add: string[];
  drop: string[];
}
type Members = Record<"partners" | "children", Delta>;

function openUnion(
  id: string,
  carry?: { delta: Members; cite: Cite | null; answer: Answer },
): void {
  const u = s!.doc.unions.find((x) => x.id === id);
  if (!u) return;
  const delta: Members = carry?.delta ?? {
    partners: { add: [], drop: [] },
    children: { add: [], drop: [] },
  };
  const lists = (k: keyof Members) => [
    ...u[k].filter((m) => !delta[k].drop.includes(m)),
    ...delta[k].add.filter((m) => !u[k].includes(m)),
  ];
  const toggle = (k: keyof Members, m: string, on: boolean) => {
    const d = delta[k];
    const was = u[k].includes(m);
    d.add = d.add.filter((x) => x !== m);
    d.drop = d.drop.filter((x) => x !== m);
    if (on && !was) d.add.push(m);
    if (!on && was) d.drop.push(m);
    draw();
    f.refresh();
  };
  const box = h("div", { class: "tree-union-lists" });
  const source = sourcePicker(() => f.refresh(), carry?.cite ?? null);
  const draw = () => {
    box.replaceChildren(
      ...(["partners", "children"] as const).map((k) =>
        h(
          "fieldset",
          { class: `tree-members tree-${k}` },
          h("legend", {}, k === "partners" ? "Partners" : "Children"),
          h(
            "ul",
            {},
            ...lists(k).map((m) =>
              h(
                "li",
                {},
                nameOf(m),
                button("×", () => toggle(k, m, false), "z2-btn tree-drop"),
              ),
            ),
          ),
          h(
            "select",
            {
              class: "tree-add",
              "aria-label": `Add to ${k}`,
              onchange: (e: Event) => {
                const v = (e.target as HTMLSelectElement).value;
                if (v) toggle(k, v, true);
              },
            },
            h("option", { value: "" }, `Add to ${k}…`),
            ...s!.doc.people
              .filter((p) => !lists(k).includes(p.id))
              .map((p) => h("option", { value: p.id }, p.name || p.id)),
          ),
        ),
      ),
    );
  };
  const changed = () =>
    (["partners", "children"] as const).some((k) => delta[k].add.length || delta[k].drop.length);
  const build = (): Edit | null => {
    const cite = source.cite();
    return cite && changed()
      ? {
          on: "union",
          op: "change",
          id,
          partners: lists("partners"),
          children: lists("children"),
          cite,
        }
      : null;
  };
  const f = form(build, () => {}, box, source.node);
  f.moved = (answer) => openUnion(id, { delta, cite: source.cite(), answer });
  draw();
  const drop = form(
    () => ({ on: "union", op: "remove", id }),
    () => {},
  );
  drop.save.textContent = `Remove ${id}`;
  drop.save.classList.add("tree-danger");
  drop.refresh();
  openSheet(`Union ${id}`, "tree-sheet-union", f.node, drop.node);
  if (carry) (showRefusal(f, carry.answer, () => {}), f.refresh());
}

function openCollection(): void {
  if (!s) return;
  const title = field("Name", "title", "");
  let kind: CollectionKind = "household";
  const count = h("p", { class: "tree-pick-count" });
  const picking: Picking = {
    kind,
    chosen: [],
    changed: () => {
      count.textContent =
        picking.kind === "branch"
          ? picking.chosen[0]
            ? `Branch of ${nameOf(picking.chosen[0])}`
            : "Tap the person the branch starts from"
          : `Tap people to add · ${picking.chosen.length} chosen`;
      f.refresh();
    },
  };
  const kinds = h(
    "div",
    { class: "tree-choices" },
    ...(
      [
        ["household", "Household"],
        ["branch", "Branch of…"],
        ["set", "Any set"],
      ] as const
    ).map(([value, text]) =>
      h(
        "label",
        { class: "tree-choice" },
        h("input", {
          type: "radio",
          name: "ckind",
          value,
          checked: value === kind,
          onchange: () => {
            kind = value;
            picking.kind = value;
            if (value === "branch") picking.chosen = picking.chosen.slice(0, 1);
            picking.changed();
            decorate();
          },
        }),
        h("span", {}, text),
      ),
    ),
  );
  const build = (): Edit | null => {
    const name = title.querySelector("input")!.value.trim();
    if (!name) return null;
    return {
      on: "collection",
      op: "create",
      title: name,
      kind,
      members: kind === "branch" ? [] : picking.chosen,
      root: kind === "branch" ? (picking.chosen[0] ?? null) : null,
    };
  };
  const f = form(build, () => {}, count, title, kinds);
  openSheet("New collection", "tree-sheet-collection", f.node);
  s.picking = picking;
  document.documentElement.classList.add("tree-picking");
  picking.changed();
  decorate();
}

async function openHistory(): Promise<void> {
  if (!s) return;
  const list = h("ol", { class: "tree-history" });
  const foot = h("p", { class: "tree-history-foot" });
  openSheet("History", "tree-sheet-history", list, foot);
  let commits: Commit[];
  let status: Status;
  try {
    [commits, status] = await Promise.all([s.door.history(), s.door.status()]);
  } catch (e) {
    foot.textContent = `History could not be read: ${readFailure(e)}`;
    return;
  }
  foot.textContent =
    `Public page: ${short(status.rendered ?? "not rendered")}` +
    (status.rendered === status.head ? " · live" : " · catching up");
  if (!commits.length) list.append(h("li", { class: "tree-cited" }, "No edits yet."));
  for (const c of commits) list.append(historyRow(c));
}

function historyRow(c: Commit): HTMLElement {
  const said = h("div", { class: "tree-refusal", role: "alert" });
  const undo = button("Undo", () => void revert(c, undo, said), "z2-btn tree-undo");
  undo.disabled = !writable();
  return h(
    "li",
    { class: "tree-commit", "data-sha": c.sha },
    h("code", {}, short(c.sha)),
    h("span", { class: "tree-commit-who" }, `${c.author} · ${c.at.slice(11, 16)}`),
    h("span", { class: "tree-commit-subject" }, c.subject),
    undo,
    said,
  );
}

async function revert(c: Commit, undo: HTMLButtonElement, said: HTMLElement): Promise<void> {
  if (!s) return;
  undo.disabled = true;
  said.replaceChildren();
  const answer = await s.door.revert(s.head, c.sha);
  if (answer.ok) {
    if (await reload()) published(answer.sha);
    else updateStrip(`Saved ${short(answer.sha)}, but the tree could not be reloaded.`);
    await openHistory();
    return;
  }
  undo.disabled = false;
  if (answer.reasons.some((r) => r.rule === "moved")) await reload();
  said.replaceChildren(
    h("p", { class: "tree-refusal-head" }, "Undo refused. Nothing was committed."),
    h("ul", {}, ...answer.reasons.map((r) => reasonItem(r))),
  );
}
