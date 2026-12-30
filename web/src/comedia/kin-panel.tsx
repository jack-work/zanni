import { applyRoot, inverse, type JsonObject, type Patch, type Path } from "figaro-forms";
import type { AriaClient } from "figaro-forms/aria";
import { boundFormAtom } from "figaro-forms/aria/jotai";
import { useAtomValue } from "jotai";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, type TreeItem } from "zanni-react";
import { tellRefusal } from "zanni-react/jotai/lib/form-edit";
import type { FieldRule } from "zanni-react/jotai/components/form-fields";
import type { Place } from "../order/drawn";
import { useAboveKeyboard } from "./above-keyboard";
import {
  birthsOf,
  bornIn,
  kinChange,
  nameIn,
  putBack,
  removedIn,
  tears,
  wedIn,
  type KinAct,
  type KinChange,
  type Removed,
  type Union,
} from "./family-acts";
import { holesIn, islandsOf, familyDoc, kinId, faultsOf } from "./family-doc";
import { Fields } from "./fields";
import { KinBits } from "./kin-bits";
import { Hits, matching } from "./find";

const NAMES: Record<string, string> = {
  name: "Name",
  given: "Given name",
  family: "Family name",
  born: "Born",
  died: "Died",
  date: "when",
  place: "where",
};
const PERSON = ["name", "given", "family", "born", "died"];
const EVENT = ["date", "place"];
const NEAR = 5;
const MEANWHILE =
  "Somebody else was tied to this meanwhile, and would be left hanging. Remove them first.";

export function kinRule(path: Path): FieldRule | undefined {
  const [, , field, inner] = path;
  if (field === undefined) return { closed: true };
  const name = NAMES[inner ?? field];
  if (!PERSON.includes(field) || name === undefined) return { hidden: true };
  return { name, plain: true, closed: true, open: true };
}

export function kinAlways(path: Path): readonly string[] {
  if (path.length === 2) return PERSON;
  return path.length === 3 && (path[2] === "born" || path[2] === "died") ? EVENT : [];
}

const ACTS: Record<KinAct, { readonly button: string; readonly go: string }> = {
  partner: { button: "Add a partner", go: "Add" },
  child: { button: "Add a child", go: "Add" },
  parent: { button: "Add a parent", go: "Add" },
  tie: { button: "Tie to somebody here", go: "Tie" },
  born: { button: "Make a child of somebody here", go: "Tie" },
  unborn: { button: "Not a child of", go: "Take out" },
  untie: { button: "Untie", go: "Untie" },
  remove: { button: "Remove", go: "Remove" },
  mend: { button: "Write the name again", go: "Save" },
  clear: { button: "Take this place out", go: "Take it out" },
};

interface Parting {
  readonly u: Union;
  readonly from: readonly string[];
  readonly leaver: string;
}

export interface LastKin {
  readonly said: string;
  readonly back: Patch;
}

interface KinPanelProps {
  readonly client: AriaClient;
  readonly place: Place;
  readonly node: string;
  readonly items: readonly TreeItem[];
  readonly me: string;
  readonly last: LastKin | undefined;
  readonly onLast: (last: LastKin | undefined) => void;
  readonly onNode: (id: string) => void;
}

const and = (names: readonly string[]): string =>
  names.length < 2
    ? (names[0] ?? "")
    : names.slice(0, -1).join(", ") + " and " + (names.at(-1) as string);

export function KinPanel(props: KinPanelProps) {
  const { client, place, node, items, me, last, onLast, onNode } = props;
  const { form } = place;
  const person = place.path[1] as string;
  const state = useAtomValue(boundFormAtom(client, form));
  const [act, setAct] = useState<KinAct>();
  const [name, setName] = useState("");
  const [other, setOther] = useState<string>();
  const [family, setFamily] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const box = useRef<HTMLFormElement>(null);
  const root = state.root as JsonObject;
  const titles = new Map(items.map((n) => [n.id, n.title]));
  const nameOf = (id: string) => titles.get(kinId(form, id)) ?? "";
  const wed = wedIn(root, person);
  const alone = wed.filter((u) => u.partners.length === 1 && u.children.length > 0);
  const hole = useMemo(() => holesIn(root).has(person), [root, person]);
  const odd = useMemo(() => {
    const { twice, circle } = faultsOf(root);
    return twice.has(person) || (circle.has(person) && birthsOf(root, person).length > 0);
  }, [root, person]);
  const loose = useMemo(() => islandsOf(familyDoc(root)).length > 1, [root]);
  const partings = useMemo(() => {
    const may = (union: string, leaver: string) =>
      "patch" in kinChange(root, { act: "untie", person, union, leaver });
    return wedIn(root, person)
      .filter((u) => u.partners.length > 1)
      .flatMap((u) => {
        const crowd = u.partners.length > 2;
        const from = u.partners.filter((p) => p !== person);
        const leavers = u.children.length === 0 && !crowd ? [person] : [...from, person];
        return leavers.filter((l) => may(u.id, l)).map((leaver) => ({ u, from, leaver }));
      });
  }, [root, person]);
  const childless = (bornIn(root, person)?.partners.length ?? 0) < 2;
  const choices: readonly (readonly [string, string])[] =
    act === "child"
      ? wed.length > 1
        ? wed.map((u) => [u.id, withWhom(u)] as const)
        : []
      : act === "partner" || act === "tie"
        ? alone.map((u) => [u.id, "also parent of " + and(u.children.map(nameOf))] as const)
        : act === "untie"
          ? partings.map(parting)
          : act === "born" && other
            ? wedIn(root, other).map(
                (u) => [u.id, "child of " + and(u.partners.map(nameOf))] as const,
              )
            : act === "unborn"
              ? birthsOf(root, person).map((u) => [u.id, and(u.partners.map(nameOf))] as const)
              : [];
  const offered =
    choices.length > 0 && (act === "partner" || act === "tie")
      ? ([...choices, ["", "no parent of them"]] as const)
      : choices;
  const union =
    family ?? (act === "child" ? wed[0]?.id : choices[0]?.[0]) ?? "";
  const [sure, setSure] = useState(false);

  function parting(one: Parting): readonly [string, string] {
    const { u, from, leaver } = one;
    if (from.length > 1) return [u.id + " " + leaver, nameOf(leaver) + " leaves this family"];
    const [mate = ""] = from;
    const said = "from " + nameOf(mate);
    const kids = u.children.length > 1 ? "the children stay with " : "the child stays with ";
    const keeper = leaver === mate ? person : mate;
    const words = u.children.length > 0 ? said + "; " + kids + nameOf(keeper) : said;
    return [u.id + " " + leaver, words];
  }
  function withWhom(u: Union): string {
    const others = u.partners.filter((p) => p !== person).map(nameOf);
    return others.length > 0 ? "with " + and(others) : "alone";
  }
  useEffect(() => {
    if (act) field.current?.focus({ preventScroll: true });
  }, [act]);
  useEffect(() => {
    if (last) notice.current?.scrollIntoView?.({ block: "nearest" });
  }, [last]);

  const pick = (next: KinAct | undefined) => {
    setAct(next);
    setName("");
    setOther(undefined);
    setFamily(undefined);
    setSure(false);
    setWhy("");
  };
  const edit = async (patch: Patch): Promise<string> => {
    const replica = client.forms.retain(form);
    try {
      if (tears(patch, replica.root)) return MEANWHILE;
      const got = await replica.edit(patch);
      if (got.ok) return "";
      const told = tellRefusal(got.refusal);
      return told.said + (told.why ? " " + told.why : "");
    } finally {
      client.forms.release(form);
    }
  };
  const write = async (made: KinChange & { readonly patch: Patch }): Promise<boolean> => {
    setWhy("");
    setBusy(true);
    const bad = await edit(made.patch);
    setBusy(false);
    setWhy(bad);
    return bad === "";
  };
  const whoIs = (id: string) => nameOf(id) || nameIn(root, id);
  const nearest = (id: string): string | undefined =>
    [
      ...wedIn(root, id).flatMap((u) => u.partners),
      ...(bornIn(root, id)?.partners ?? []),
      ...wedIn(root, id).flatMap((u) => u.children),
    ].find((p) => p !== id);
  const toldOf = (one: Removed): string => {
    if (one.what) return one.what + " of " + one.name;
    const as = (what: string, ids: readonly string[]) =>
      ids.length > 0 ? [what + " of " + and(ids.map(whoIs))] : [];
    const near = [...as("child", one.parents), ...as("partner", one.partners)];
    const kin = near.length > 0 ? near : as("parent", one.children);
    return one.tie ? one.name + ", no longer " + and(kin) : [one.name, ...kin].join(", ");
  };
  const [refused, setRefused] = useState<{ readonly id: string; readonly said: string }>();
  const refusal = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (refused) refusal.current?.scrollIntoView?.({ block: "nearest" });
  }, [refused]);
  const removed = removedIn(root);
  const send = async () => {
    if (!act || busy) return;
    const [tie = "", leaver] = union.split(" ");
    const made = kinChange(root, {
      act,
      person,
      name,
      other,
      ...(tie && { union: tie }),
      ...(leaver && { leaver }),
      ...(sure && { sure }),
    });
    if ("why" in made) {
      setSure(made.sure === true);
      return setWhy(made.why);
    }
    const near = act === "remove" || act === "clear" ? nearest(person) : undefined;
    if (!(await write(made))) return;
    const said =
      act === "tie"
        ? nameOf(person) + " and " + nameOf(made.person) + " are a couple now."
        : act === "untie"
          ? "They are not a couple any more."
          : act === "born"
            ? nameOf(person) + " is a child of " + nameOf(other as string) + " now."
          : act === "unborn"
            ? nameOf(person) + " is taken out of that family."
          : act === "clear"
            ? "The empty place is out of the tree."
          : act === "remove"
            ? nameOf(person) + " is removed."
            : name.trim() + " is in the tree.";
    onLast({ said, back: inverse(made.patch) });
    pick(undefined);
    if (near) onNode(kinId(form, near));
    else if (made.person !== person && act !== "tie" && act !== "born" && act !== "untie")
      onNode(kinId(form, made.person));
  };
  const restore = async (one: Removed) => {
    if (busy) return;
    const refuse = (said: string) => setRefused({ id: one.id, said });
    setRefused(undefined);
    const made = putBack(root, one.id);
    if ("why" in made) return refuse(made.why);
    setBusy(true);
    const bad = await edit(made.patch);
    setBusy(false);
    if (bad) return refuse(bad);
    onLast({ said: toldOf(one) + " is put back.", back: inverse(made.patch) });
    onNode(kinId(form, made.person));
  };
  const takeBack = async () => {
    if (!last || busy) return;
    setBusy(true);
    const bad = await edit(last.back);
    setBusy(false);
    if (bad) return setWhy(bad);
    onLast(undefined);
  };
  const found =
    (act === "tie" || act === "born") && !other
      ? matching(
          items.filter((n) => n.id !== node),
          name,
        ).slice(0, NEAR)
      : [];
  const rows = found.length + offered.length;
  useAboveKeyboard(box, act !== undefined, [act, rows, other, why]);
  const people = Object.keys((root.people ?? {}) as JsonObject);
  const spot = {
    form,
    title: "Person",
    at: () => place.path,
    rule: kinRule,
    always: kinAlways,
  };
  const acts = hole
    ? (["mend", "clear"] as const)
    : (Object.keys(ACTS) as KinAct[]).filter(
        (a) =>
          a !== "mend" &&
          a !== "clear" &&
          (a !== "parent" || childless) &&
          (a !== "untie" || partings.length > 0) &&
          (a !== "unborn" || odd) &&
          (a !== "born" || (loose && bornIn(root, person) === undefined)),
      );
  const gone = hole ? removed.find((r) => r.who === person && !r.tie && !r.what) : undefined;
  const asks = act === "tie" || act === "born";
  if (!hole && !people.includes(person)) return null;
  return (
    <>
      {last && (
        <p ref={notice} className="com-kin-said" role="status">
          {last.said}{" "}
          <button type="button" className="com-btn" disabled={busy} onClick={() => void takeBack()}>
            Take it back
          </button>
        </p>
      )}
      <section className="com-kin" aria-label="Family">
        {hole && (
          <p className="com-kin-hole">
            Somebody stood here and was taken out while others were tied to them. Say who it was, or
            take the place out.
          </p>
        )}
        <p className="com-acts">
          {gone && (
            <button
              type="button"
              className="com-btn"
              disabled={busy}
              onClick={() => void restore(gone)}
            >
              {"Put back " + gone.name}
            </button>
          )}
          {acts.map((a) => (
            <button
              key={a}
              type="button"
              className="com-btn"
              aria-expanded={a === act}
              disabled={busy}
              onClick={() => pick(a === act ? undefined : a)}
            >
              {ACTS[a].button}
            </button>
          ))}
        </p>
        {gone && refused?.id === gone.id && (
          <p className="zr-act-said" role="alert" data-ok="false">
            {refused.said}
          </p>
        )}
        {act && (
          <form
            ref={box}
            className="zr-act"
            aria-label={ACTS[act].button}
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
              e.stopPropagation();
              pick(undefined);
            }}
          >
            {act === "remove" ? (
              <p>{"Takes " + nameOf(person) + " out of the tree. It can be put back later."}</p>
            ) : act === "clear" ? (
              <p>Takes the empty place out of its families. It can be put back later.</p>
            ) : act === "untie" || act === "unborn" ? null : other ? (
              <p>
                {nameOf(person) + " and " + nameOf(other)}{" "}
                <button type="button" className="com-btn" onClick={() => pick(act)}>
                  Somebody else
                </button>
              </p>
            ) : (
              <input
                ref={field}
                className="zr-input"
                aria-label={asks ? "Find the other one" : "Name"}
                placeholder={asks ? "Find the other one" : "Name"}
                autoComplete="off"
                value={name}
                disabled={busy}
                onChange={(e) => {
                  setName(e.target.value);
                  setWhy("");
                }}
              />
            )}
            {found.length > 0 && (
              <div className="com-kin-found">
                <Hits
                  items={found}
                  query={name}
                  onPick={(id) => setOther(people.find((p) => kinId(form, p) === id))}
                />
              </div>
            )}
            {offered.length > 0 && (
              <div className="zr-act-choices" role="group" aria-label="Which family">
                {offered.map(([id, words]) => (
                  <Button key={id} aria-pressed={id === union} onClick={() => setFamily(id)}>
                    {words}
                  </Button>
                ))}
              </div>
            )}
            {why && (
              <p className="zr-act-said" role="alert" data-ok="false">
                {why}
              </p>
            )}
            <div className="zr-ff-pair">
              <Button type="submit" variant="accent" disabled={busy}>
                {busy ? "Saving" : sure ? "Tie all the same" : ACTS[act].go}
              </Button>
              <Button onClick={() => pick(undefined)}>Cancel</Button>
            </div>
          </form>
        )}
        {!act && why && (
          <p className="zr-act-said" role="alert" data-ok="false">
            {why}
          </p>
        )}
      </section>
      {!hole && <Fields client={client} node={node} spots={[spot]} />}
      {!hole && (
      <KinBits
        key={person}
        client={client}
        form={form}
        person={person}
        node={node}
        root={root}
        me={me}
        edit={edit}
        onLast={onLast}
      />
      )}
      {removed.length > 0 && (
        <details className="com-kin-removed">
          <summary>{"Removed: " + removed.length}</summary>
          <ul>
            {removed.map((one) => (
              <li key={one.id}>
                <span>
                  {toldOf(one)} <time dateTime={one.at}>{one.at.slice(0, 10)}</time>
                </span>
                <button
                  type="button"
                  className="com-btn"
                  aria-label={"Put back " + toldOf(one)}
                  disabled={busy}
                  onClick={() => void restore(one)}
                >
                  Put back
                </button>
                {refused?.id === one.id && (
                  <p ref={refusal} className="zr-act-said" role="alert" data-ok="false">
                    {refused.said}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
