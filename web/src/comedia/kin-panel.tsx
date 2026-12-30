import { inverse, type JsonObject, type Patch, type Path } from "figaro-forms";
import type { AriaClient } from "figaro-forms/aria";
import { boundFormAtom } from "figaro-forms/aria/jotai";
import { useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import { Button, type TreeItem } from "zanni-react";
import { tellRefusal } from "zanni-react/jotai/lib/form-edit";
import type { FieldRule } from "zanni-react/jotai/components/form-fields";
import type { Place } from "../order/drawn";
import { bornIn, kinChange, wedIn, type KinAct, type Union } from "./family-acts";
import { kinId } from "./family";
import { Fields } from "./fields";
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
};

export interface LastKin {
  readonly said: string;
  readonly back: Patch;
}

interface KinPanelProps {
  readonly client: AriaClient;
  readonly place: Place;
  readonly node: string;
  readonly items: readonly TreeItem[];
  readonly last: LastKin | undefined;
  readonly onLast: (last: LastKin | undefined) => void;
  readonly onNode: (id: string) => void;
}

const and = (names: readonly string[]): string =>
  names.length < 2
    ? (names[0] ?? "")
    : names.slice(0, -1).join(", ") + " and " + (names.at(-1) as string);

export function KinPanel(props: KinPanelProps) {
  const { client, place, node, items, last, onLast, onNode } = props;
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
  const childless = (bornIn(root, person)?.partners.length ?? 0) < 2;
  const choices: readonly (readonly [string, string])[] =
    act === "child"
      ? wed.length > 1
        ? wed.map((u) => [u.id, withWhom(u)] as const)
        : []
      : act === "partner" || act === "tie"
        ? alone.map((u) => [u.id, "also parent of " + and(u.children.map(nameOf))] as const)
        : [];
  const offered =
    choices.length > 0 && act !== "child"
      ? ([...choices, ["", "no parent of them"]] as const)
      : choices;
  const union =
    family ?? (act === "child" ? wed[0]?.id : choices[0]?.[0]) ?? "";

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
    setWhy("");
  };
  const edit = async (patch: Patch): Promise<string> => {
    const replica = client.forms.retain(form);
    try {
      const got = await replica.edit(patch);
      if (got.ok) return "";
      const told = tellRefusal(got.refusal);
      return told.said + (told.why ? " " + told.why : "");
    } finally {
      client.forms.release(form);
    }
  };
  const send = async () => {
    if (!act || busy) return;
    const made = kinChange(root, { act, person, name, other, ...(union && { union }) });
    if ("why" in made) return setWhy(made.why);
    setBusy(true);
    const bad = await edit(made.patch);
    setBusy(false);
    if (bad) return setWhy(bad);
    const said =
      act === "tie"
        ? nameOf(person) + " and " + nameOf(made.person) + " are a couple now."
        : name.trim() + " is in the tree.";
    onLast({ said, back: inverse(made.patch) });
    pick(undefined);
    if (act !== "tie") onNode(kinId(form, made.person));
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
    act === "tie" && !other
      ? matching(
          items.filter((n) => n.id !== node),
          name,
        ).slice(0, NEAR)
      : [];
  const rows = found.length + offered.length;
  useEffect(() => {
    if (act) box.current?.scrollIntoView?.({ block: "nearest" });
  }, [act, rows, other]);
  const people = Object.keys((root.people ?? {}) as JsonObject);
  const spot = {
    form,
    title: "Person",
    at: () => place.path,
    rule: kinRule,
    always: kinAlways,
  };
  if (!people.includes(person)) return null;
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
        <p className="com-acts">
          {(Object.keys(ACTS) as KinAct[])
            .filter((a) => a !== "parent" || childless)
            .map((a) => (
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
            {other ? (
              <p>
                {nameOf(person) + " and " + nameOf(other)}{" "}
                <button type="button" className="com-btn" onClick={() => setOther(undefined)}>
                  Somebody else
                </button>
              </p>
            ) : (
              <input
                ref={field}
                className="zr-input"
                aria-label={act === "tie" ? "Find the other one" : "Name"}
                placeholder={act === "tie" ? "Find the other one" : "Name"}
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
                {busy ? "Saving" : ACTS[act].go}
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
      <Fields client={client} node={node} spots={[spot]} />
    </>
  );
}
