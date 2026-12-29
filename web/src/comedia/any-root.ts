import type { TreeNode, TreeState } from "figaro-forms/aria";
import { TREE_NODES_MAX, plural, type TreeDetail, type TreeFact, type TreeItem } from "zanni-react";
import { holdsSecret, isSecretKey } from "zanni-react/jotai/lib/form-edit";
import { augustTree, queueTree } from "../order/august";
import { bare, formId } from "../order/charter";
import { FAULT, type Drawn, type Place, type ReadForm } from "../order/drawn";
import { isFamily, familyTree } from "./family";
import { lookIn } from "./look";

const FORM = /^@[0-9a-f]{8,32}$/;
const DEEPEST = 8;
const HIDDEN = new Set(["system", "ui"]);

type Obj = Readonly<Record<string, unknown>>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isForm = (v: unknown): v is string => typeof v === "string" && FORM.test(v);
const inner = (v: unknown): boolean =>
  isObj(v) || isForm(v) || (Array.isArray(v) && v.some((x) => isObj(x) || isForm(x)));

export const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export function resolveRoot(tree: TreeState, named: string): string {
  if (tree.nodes.has(named)) return named;
  const wanted = slug(named);
  for (const n of tree.nodes.values()) {
    if (n.handle && slug(n.handle) === wanted) return n.id;
    if (n.roleName && slug(n.roleName) === wanted) return n.id;
  }
  const start = bare(named);
  if (!/^[0-9a-f]{5,32}$/.test(start)) return named;
  const hits = [...tree.nodes.keys()].filter((id) => bare(id).startsWith(start));
  return hits.length === 1 ? (hits[0] as string) : formId(start);
}

function figaroTree(tree: TreeState, root: string): Drawn {
  const nodes: TreeItem[] = [];
  const details = new Map<string, () => TreeDetail>();
  const walk = (n: TreeNode, parent: string | undefined): void => {
    if (details.has(n.id) || nodes.length >= TREE_NODES_MAX) return;
    const facts: TreeFact[] = [{ name: "id", value: n.id }];
    if (n.mantra) facts.push({ name: "works on", value: n.mantra });
    details.set(n.id, () => ({ facts, sections: [] }));
    const tone = n.state === "active" ? "active" : n.state === "dormant" ? "off" : "idle";
    nodes.push({
      id: n.id,
      title: n.mantra || n.handle || n.label,
      state: { word: n.state, tone },
      face: { kind: "figaro" },
      ...(parent && { parent }),
      ...(n.handle && { who: n.handle }),
    });
    for (const id of n.children) {
      const kid = tree.nodes.get(id);
      if (kid) walk(kid, n.id);
    }
  };
  const top = tree.nodes.get(root);
  if (top) walk(top, undefined);
  return { nodes, details, left: 0, nextAt: Infinity };
}

function contentTree(
  tree: TreeState,
  root: string,
  read: ReadForm,
  opened: ReadonlySet<string>,
): Drawn {
  const nodes: TreeItem[] = [];
  const details = new Map<string, () => TreeDetail>();
  const spots = new Map<string, Place>();
  let left = 0;
  const nameOf = (id: string): string => tree.nodes.get(id)?.roleName ?? id;
  const put = (item: TreeItem, facts: readonly TreeFact[]): boolean => {
    if (nodes.length >= TREE_NODES_MAX) {
      left += 1;
      return false;
    }
    nodes.push(item);
    details.set(item.id, () => ({ facts, sections: [] }));
    return true;
  };
  const content = (
    id: string,
    title: string,
    parent: string | undefined,
    v: unknown,
    place: Place,
  ): void => {
    const deep = place.path.length;
    const entries = Object.entries(v as Obj).filter(([k]) => deep > 0 || !HIDDEN.has(k));
    const kids = entries.filter(([, x]) => inner(x));
    const facts = entries
      .filter((e) => !kids.includes(e))
      .map(([name, x]) => {
        const secret = place.path.some(isSecretKey) || isSecretKey(name) || holdsSecret(x);
        const value = typeof x === "string" ? x : JSON.stringify(x);
        return { name, value: secret ? "not shown here" : value };
      });
    const look = parent === undefined || id.startsWith("@") ? lookIn(v as Obj) : undefined;
    const state = { word: plural(entries.length, "key", "keys"), tone: "idle" as const };
    if (!put({ id, title, state, ...(parent && { parent }), ...(look && { look }) }, facts)) return;
    if (deep > 0) spots.set(id, place);
    for (const [key, x] of kids) {
      const at = id + "/" + key;
      if (isForm(x)) link(x, key, id);
      else if (deep < DEEPEST) {
        content(at, key, id, x, { form: place.form, path: [...place.path, key] });
      }
    }
  };
  const link = (form: string, key: string, parent: string): void => {
    const known = details.has(form);
    const id = known ? parent + "/" + key + ">" + form : form;
    const title = key + ": " + nameOf(form);
    if (known || !opened.has(form)) {
      const state = { word: known ? "shown elsewhere" : "form", tone: "idle" as const };
      const item = { id, title, parent, state, ...(!known && { more: 1 }) };
      put(item, [{ name: "form", value: form }]);
      return;
    }
    drawForm(form, title, parent);
  };
  const drawForm = (form: string, title: string, parent: string | undefined): void => {
    const got = read(form);
    if (got.look === "ready") return content(form, title, parent, got.root, { form, path: [] });
    const state = { word: FAULT[got.look], tone: got.look === "loading" ? "idle" : "bad" } as const;
    put({ id: form, title, state, ...(parent && { parent }) }, [{ name: "form", value: form }]);
  };
  drawForm(root, nameOf(root), undefined);
  return { nodes, details, spots, left, nextAt: Infinity };
}

export function anyRootTree(
  tree: TreeState,
  root: string,
  read: ReadForm,
  now: number,
  opened: ReadonlySet<string>,
): Drawn {
  if (tree.nodes.get(root)?.kind === "aria") return figaroTree(tree, root);
  const got = read(root);
  if (got.look === "ready" && got.root.august !== undefined) {
    return augustTree(root, read, now, opened);
  }
  if (got.look === "ready" && got.root.august_index !== undefined) {
    return queueTree({ forms: [root], as: "owners" }, read, now, opened);
  }
  if (got.look === "ready" && isFamily(got.root)) return familyTree(root, got.root);
  return contentTree(tree, root, read, opened);
}
