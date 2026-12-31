import type { JsonObject, Path } from "figaro-forms";
import { getAt } from "figaro-forms";
import type { AriaClient } from "figaro-forms/aria";
import { boundFormAtom } from "figaro-forms/aria/jotai";
import { useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import { Button } from "zanni-react";
import { tellRefusal } from "zanni-react/jotai/lib/form-edit";
import { unsavedOf, type Unsaved } from "zanni-react/jotai/lib/unsaved";
import {
  actNamed,
  actsOn,
  closes,
  hinders,
  kidOf,
  kidsOf,
  newId,
  standsBy,
  writeAct,
  type Act,
  type Inputs,
  type Kid,
} from "./august-acts";
import { deskOf, whileWriting } from "./kept-acts";

const READ_MS = 8000;
const COMMENT_TRIES = 3;
const NOTHING: Inputs = { text: "", proof: "COMMIT", result: "WONT_DO", verdict: "PASS", by: "" };

const CHOICES = {
  proof: { COMMIT: "commit", LOG: "log", PAGE: "page" },
  result: { WONT_DO: "won't do", OBSOLETE: "obsolete", SUPERSEDED: "superseded" },
  verdict: { PASS: "pass", CHANGES: "asks for changes" },
} as const;

const titled = (name: string): string => name.slice(0, 1).toUpperCase() + name.slice(1);

interface Told {
  readonly said: string;
  readonly why: string;
}

type Choosing = keyof typeof CHOICES;

async function readKids(client: AriaClient, forms: readonly string[]): Promise<Kid[]> {
  const late = new Promise<never>((_, no) => setTimeout(() => no(new Error("late")), READ_MS));
  late.catch(() => {});
  return Promise.all(
    forms.map(async (form) => {
      const replica = client.forms.retain(form);
      try {
        await Promise.race([replica.ready(), late]);
        return kidOf((replica.root.august ?? {}) as JsonObject);
      } finally {
        client.forms.release(form);
      }
    }),
  );
}

export interface ActsProps {
  readonly client: AriaClient;
  readonly form: string;
  readonly at: (root: JsonObject) => Path;
  readonly node: string;
  readonly person: string;
  readonly openAmong: (refs: readonly string[]) => readonly string[];
}

export function ActPanel({ client, form, at, node, person, openAmong }: ActsProps) {
  const state = useAtomValue(boundFormAtom(client, form));
  const inside = at(state.root);
  const path: Path = inside.length === 0 ? ["august"] : inside;
  const issue = getAt(state.root, path) as JsonObject | undefined;
  const unsaved = unsavedOf(client);
  const desk = deskOf(form, node);
  const [mine] = useState(() => unsaved.all().filter((u) => u.form === desk));
  const left = mine.at(-1);
  const [chosen, setChosen] = useState(left?.path[0]);
  const [typed, setTyped] = useState<Readonly<Record<string, Inputs>>>(() =>
    Object.fromEntries(
      mine.map((u) => [u.path[0], { ...NOTHING, ...(JSON.parse(u.draft) as Partial<Inputs>) }]),
    ),
  );
  const given = typed[chosen ?? ""] ?? NOTHING;
  const typeFor = (name: string, words: Inputs) => setTyped((was) => ({ ...was, [name]: words }));
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(left && { said: left.said, why: left.why });
  const field = useRef<HTMLTextAreaElement>(null);
  const there = useRef(true);
  const latest = useRef({ typed, sending: "" });
  latest.current = { typed, sending: busy ? (chosen ?? "") : "" };

  const draftOf = (name: string, words: Inputs, told: Told): Unsaved => ({
    form: desk,
    path: [name],
    origin: node,
    kind: "text",
    draft: JSON.stringify(words),
    ...told,
  });
  const keep = (name: string, words: Inputs, told: Told) => {
    unsaved.keep(draftOf(name, words, told));
  };
  const written = () =>
    Object.entries(latest.current.typed)
      .filter(([name, words]) => name !== latest.current.sending && words.text.trim())
      .map(([name, words]) => draftOf(name, words, { said: "This is not sent yet.", why: "" }));
  useEffect(() => {
    there.current = true;
    for (const u of unsaved.all().filter((one) => one.form === desk)) unsaved.drop(desk, u.path);
    const leave = whileWriting(written);
    return () => {
      leave();
      there.current = false;
      written().forEach((one) => unsaved.keep(one));
    };
  }, []);
  useEffect(() => {
    if (chosen) field.current?.focus({ preventScroll: true });
  }, [chosen]);

  if (!issue || typeof issue.state !== "string") return null;
  const acts = actsOn(issue, Date.now());
  const offered = acts.find((a) => a.name === chosen);
  const act = offered ?? actNamed(chosen);
  const lost = act !== undefined && offered === undefined && !busy;
  const write = (more: Partial<Inputs>) => {
    if (chosen) typeFor(chosen, { ...given, ...more });
    setSaid(undefined);
  };
  const pick = (name: string | undefined) => {
    setChosen(name);
    setSaid(undefined);
  };
  const send = async (one: Act) => {
    setBusy(true);
    setSaid(undefined);
    const told = await perform(one).catch(() => ({
      said: "One of its children could not be read, so it is not closed.",
      why: "",
    }));
    if (!there.current) {
      if (told) keep(one.name, given, told);
      return;
    }
    setBusy(false);
    if (told) return setSaid(told);
    setChosen(undefined);
    typeFor(one.name, NOTHING);
  };
  const perform = async (one: Act, again = COMMENT_TRIES): Promise<Told | undefined> => {
    const kids = kidsOf(issue);
    const far = closes(one.name) ? await readKids(client, kids.forms) : [];
    const now = Date.now();
    const replica = client.forms.retain(form);
    try {
      const root = replica.root;
      const own = getAt(root, path) as JsonObject;
      if (!actsOn(own, now).some((a) => a.name === one.name)) {
        return { said: "This was not sent.", why: "" };
      }
      const waitsFor = openAmong((own.after ?? []) as string[]);
      const bad = hinders(own, one, given, { now, kids: [...kids.inline, ...far], waitsFor });
      if (bad) return { said: bad, why: "" };
      const { patch, tooLong } = writeAct(root, path, one.name, given, { person }, now, newId());
      if (tooLong) return { said: tooLong, why: "" };
      const got = await replica.edit(patch);
      const overtaken = !got.ok && got.refusal.kind === "conflict";
      if (overtaken && one.name === "comment" && again > 0) return await perform(one, again - 1);
      return got.ok ? undefined : tellRefusal(got.refusal, "issue");
    } finally {
      client.forms.release(form);
    }
  };

  const choice = (key: Choosing) => (
    <div key={key} className="zr-act-choices" role="group" aria-label={key}>
      {Object.entries(CHOICES[key]).map(([value, words]) => (
        <Button
          key={value}
          aria-pressed={given[key] === value}
          disabled={busy}
          onClick={() => write({ [key]: value })}
        >
          {words}
        </Button>
      ))}
    </div>
  );
  return (
    <section className="com-august" aria-label="What can be done">
      <p className="com-acts">
        {acts.map((a) => (
          <button
            key={a.name}
            type="button"
            className="com-btn"
            aria-expanded={a.name === chosen}
            disabled={busy}
            onClick={() => pick(a.name === chosen ? undefined : a.name)}
          >
            {titled(a.name)}
          </button>
        ))}
      </p>
      {act && (
        <div
          className="zr-act"
          onKeyDown={(e) => {
            if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
            e.stopPropagation();
            pick(undefined);
          }}
        >
          {lost && (
            <p className="zr-act-said" role="alert" data-ok="false">
              {standsBy(issue) + ", so '" + titled(act.name) + "' was not sent."}
            </p>
          )}
          {act.says && !lost && <p>{act.says}</p>}
          {(["verdict", "proof", "result"] as const)
            .filter((k) => act.asks.includes(k) && !lost)
            .map(choice)}
          {!lost && act.asks.includes("result") && given.result === "SUPERSEDED" && (
            <input
              className="zr-input"
              aria-label="The issue that takes its place"
              placeholder="@form#id"
              value={given.by}
              disabled={busy}
              onChange={(e) => write({ by: e.target.value })}
            />
          )}
          {act.asks.includes("text") && (!lost || given.text) && (
            <textarea
              ref={field}
              className="zr-input"
              rows={act.asks.length === 1 ? 3 : 2}
              aria-label={act.label}
              placeholder={act.label}
              value={given.text}
              disabled={busy}
              data-skip-autofocus=""
              onChange={(e) => write({ text: e.target.value })}
            />
          )}
          {lost ? (
            <div className="zr-act-choices">
              {given.text.trim() && (
                <Button
                  onClick={() => {
                    typeFor("comment", { ...NOTHING, text: given.text });
                    typeFor(act.name, NOTHING);
                    pick("comment");
                  }}
                >
                  Comment instead
                </Button>
              )}
              <Button
                onClick={() => {
                  pick(undefined);
                  typeFor(act.name, NOTHING);
                }}
              >
                Let it be
              </Button>
            </div>
          ) : (
            <Button
              variant="accent"
              className="zr-act-go"
              disabled={busy}
              onClick={() => void send(act)}
            >
              {busy ? "Sending" : act.go}
            </Button>
          )}
          {said && !lost && (
            <p className="zr-act-said" role="alert" data-ok="false">
              {said.said + (said.why ? " (" + said.why + ")" : "")}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
