import type { AriaClient } from "figaro-forms/aria";
import type { JsonObject, Path } from "figaro-forms";
import { FormFields, type FieldRule } from "zanni-react/jotai/components/form-fields";
import { unsavedOf } from "zanni-react/jotai/lib/unsaved";
import { useSyncExternalStore } from "react";
import type { Work } from "../order/drawn";
import type { Forms } from "../order/tree-forms";
import { formId } from "../order/charter";

const QUEUE = "queue:";
const BY_ACTION = new Set(["state", "claim", "close", "offered", "verdict"]);
const FIXED = new Set(["id", "spec", "asked", "carried", "parent", "comments", "praxis"]);
const HELD = new Set([
  "name",
  "role-name",
  "aria_id",
  "target-aria",
  "succession-policy",
  "system",
  "runtime",
]);
const HOLDS = "Figaro keeps this one to itself.";
const STEP = "This changes with an action of August, not by hand.";
const INDEX = "August writes this index itself. What you change here, it will put right again.";
const REPAIR = "This changes with an action of August, but the issue is broken: mend it by hand.";
const UNEXPECTED = "August does not expect this to change.";

export function ruleFor(path: Path): FieldRule | undefined {
  if (HELD.has(path[0] ?? "")) return { shut: HOLDS };
  if (path[0] !== "august") return undefined;
  let rest = path.slice(1);
  while (rest[0] === "children" && rest[2] === "item" && rest.length > 3) rest = rest.slice(3);
  const [first] = rest;
  if (first === undefined) return { parts: true, closed: true, open: true };
  if (first === "children") return { parts: true, closed: true };
  if (BY_ACTION.has(first)) return { shut: STEP };
  return { closed: true, ...(FIXED.has(first) && { note: UNEXPECTED }) };
}

const repairRule = (path: Path): FieldRule | undefined => {
  const rule = ruleFor(path);
  return rule?.shut === STEP ? { closed: true, note: REPAIR } : rule;
};

export function issueAt(id: string): (root: JsonObject) => Path {
  return (root) => {
    const august = root.august as
      { id?: unknown; children?: Record<string, { item?: unknown }> } | undefined;
    const inline = august?.id !== id && august?.children?.[id]?.item !== undefined;
    return inline ? ["august", "children", id, "item"] : [];
  };
}

export interface Spot {
  readonly form: string;
  readonly title: string;
  readonly note?: string;
  readonly at?: (root: JsonObject) => Path;
  readonly rule?: (path: Path) => FieldRule | undefined;
  readonly always?: (path: Path) => readonly string[];
}

const board = (id: string, name: string): Spot => ({
  form: id,
  rule: ruleFor,
  title: "Board of " + name,
  note: "What you change here, this figaro is told.",
});

export function spotsOf(
  id: string,
  forms: Forms,
  work: Work | undefined,
  drawn: Spot | undefined,
): Spot[] {
  if (drawn) return [{ ...drawn, rule: ruleFor }];
  if (id.startsWith(QUEUE))
    return [
      { form: id.slice(QUEUE.length), title: "Fields of the index", note: INDEX, rule: ruleFor },
    ];
  if (work) {
    const [form, own] = work.ref.split("#") as [string, string];
    return [
      {
        form,
        title: "Fields",
        at: issueAt(own),
        rule: work.broken.length > 0 ? repairRule : ruleFor,
      },
    ];
  }
  const tree = forms.arias();
  const node = tree.nodes.get(id);
  if (node?.kind === "aria") return [board(id, node.handle ?? node.label)];
  if (!/^@[0-9a-f]{8,32}$/.test(id)) return [];
  const holder = node?.target;
  const role = { form: formId(id), title: "Fields", rule: ruleFor };
  if (!holder) return [role];
  const name = tree.nodes.get(holder)?.handle ?? holder.slice(0, 8);
  return [
    { ...role, title: "Fields of the role", note: "What you change here, " + name + " is told." },
    board(holder, name),
  ];
}

interface FieldsProps {
  readonly client: AriaClient;
  readonly node: string;
  readonly spots: readonly Spot[];
}

export function UnsavedNote({
  client,
  node,
  onSee,
}: Omit<FieldsProps, "spots"> & { readonly onSee: (id: string) => void }) {
  const unsaved = unsavedOf(client);
  const away = useSyncExternalStore(unsaved.subscribe, unsaved.all).filter(
    (u) => u.origin !== node,
  );
  const last = away.at(-1);
  if (!last) return null;
  const name = last.path.at(-1) ?? "";
  return (
    <p className="com-unsaved" role="alert">
      {"Not saved: " + name + (away.length > 1 ? " and " + (away.length - 1) + " more" : "") + ". "}
      <button type="button" className="com-btn" onClick={() => onSee(last.origin ?? "")}>
        See it
      </button>
    </p>
  );
}

export function Fields({ client, node, spots }: FieldsProps) {
  return (
    <>
      {spots.map((s) => (
        <FormFields key={s.form + s.title} client={client} origin={node} {...s} />
      ))}
    </>
  );
}
