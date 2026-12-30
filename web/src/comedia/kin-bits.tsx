import { inverse, type JsonObject, type Patch } from "figaro-forms";
import type { AriaClient } from "figaro-forms/aria";
import { useEffect, useRef, useState } from "react";
import { Button } from "zanni-react";
import { unsavedOf } from "zanni-react/jotai/lib/unsaved";
import { useAboveKeyboard } from "./above-keyboard";
import type { KinChange } from "./family-acts";
import {
  BITS,
  bitsIn,
  dropBit,
  freeSources,
  linkSource,
  saveBit,
  type Bit,
  type BitKind,
  type Words,
} from "./family-bits";
import type { LastKin } from "./kin-panel";

const NEW = "new";
const GOES = "This is not saved. Press Escape once more to throw it away.";
const NEAR = 4;
const KINDS = Object.keys(BITS) as BitKind[];

interface KinBitsProps {
  readonly client: AriaClient;
  readonly form: string;
  readonly person: string;
  readonly node: string;
  readonly root: JsonObject;
  readonly me: string;
  readonly edit: (patch: Patch) => Promise<string>;
  readonly onLast: (last: LastKin | undefined) => void;
}

const same = (a: Words, b: Words): boolean =>
  Object.keys({ ...a, ...b }).every((k) => (a[k] ?? "") === (b[k] ?? ""));

const plain = (words: string): string =>
  words.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

interface EditorProps extends KinBitsProps {
  readonly kind: BitKind;
  readonly bit: Bit | undefined;
  readonly onDone: () => void;
}

function BitEditor(props: EditorProps) {
  const { client, form, person, node, root, me, edit, onLast, kind, bit, onDone } = props;
  const spec = BITS[kind];
  const unsaved = unsavedOf(client);
  const desk = "bits of " + form + "#" + person;
  const path = [kind, bit?.id ?? NEW, spec.one];
  const [left] = useState(() => {
    const kept = unsaved.at(desk, path);
    return kept && (JSON.parse(kept.draft) as { words: Words; base: Words });
  });
  const [base, setBase] = useState<Words>(left?.base ?? bit?.words ?? {});
  const [words, setWords] = useState<Words>(left?.words ?? bit?.words ?? {});
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const over = useRef(false);
  const there = useRef(true);
  const first = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLFormElement>(null);
  const keep = (told: string) =>
    unsaved.keep({
      form: desk,
      path,
      origin: node,
      kind: "text",
      draft: JSON.stringify({ words, base }),
      said: "This is not saved yet.",
      why: told,
    });
  const leaving = useRef(() => {});
  leaving.current = () => {
    if (!over.current && !same(words, base)) keep("");
  };
  useEffect(() => {
    there.current = true;
    unsaved.drop(desk, path);
    first.current?.focus({ preventScroll: true });
    return () => {
      there.current = false;
      leaving.current();
    };
  }, []);

  useAboveKeyboard(box, true, [why]);

  const done = () => {
    over.current = true;
    onDone();
  };
  const send = async (made: KinChange, said: string) => {
    if ("why" in made) return setWhy(made.why);
    setWhy("");
    setBusy(true);
    over.current = true;
    const bad = await edit(made.patch);
    if (bad) {
      over.current = false;
      if (!there.current) return keep(bad);
      setBusy(false);
      return setWhy(bad);
    }
    if (said) onLast({ said, back: inverse(made.patch) });
    onDone();
  };
  const moved = bit !== undefined && !same(bit.words, base);
  const save = () => {
    if (busy) return;
    if (moved && bit) {
      setBase(bit.words);
      return setWhy(
        "Somebody changed this meanwhile. It is now: " +
          (Object.values(bit.words).filter(Boolean).join(", ") || "empty") +
          ". Save again to keep yours.",
      );
    }
    if (bit && same(words, base)) return done();
    void send(saveBit(root, { person, kind, words, me, ...(bit && { id: bit.id }) }), "");
  };
  const typed = plain((words.kind ?? "").trim());
  const known =
    kind === "sources" && !bit
      ? freeSources(root, person)
          .filter((s) => plain(Object.values(s.words).join(" ")).includes(typed))
          .slice(0, NEAR)
      : [];
  return (
    <form
      ref={box}
      className="zr-act com-bit-edit"
      aria-label={bit ? "Change " + spec.one : spec.add}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          save();
        }
        if (e.key !== "Escape") return;
        e.stopPropagation();
        if (same(words, base) || why === GOES) return done();
        setWhy(GOES);
      }}
    >
      {spec.fields.map((f, i) => (
        <label key={f.key}>
          <span className="zr-act-label">{f.label}</span>
          <textarea
            ref={i === 0 ? first : undefined}
            className="zr-input"
            rows={f.long ? 4 : 1}
            value={words[f.key] ?? ""}
            disabled={busy}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || f.long || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (!e.ctrlKey && !e.metaKey) save();
            }}
            onChange={(e) => {
              setWords({ ...words, [f.key]: e.target.value });
              setWhy("");
            }}
          />
        </label>
      ))}
      {bit && bit.others > 0 && (
        <p className="zr-act-label">
          {"Also a source of " + bit.others + " more. What you change here, changes there."}
        </p>
      )}
      {known.length > 0 && (
        <div className="zr-act-choices" role="group" aria-label="Already in the tree">
          <span className="zr-act-label">Already in the tree:</span>
          {known.map((s) => (
            <Button key={s.id} onClick={() => void send(linkSource(root, person, s.id), "")}>
              {[s.words.kind, s.words.ref].filter(Boolean).join(", ")}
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
          {busy ? "Saving" : "Save"}
        </Button>
        <Button onClick={done}>Cancel</Button>
        {bit && (
          <Button
            variant="quiet"
            disabled={busy}
            onClick={() =>
              void send(
                dropBit(root, person, kind, bit.id),
                spec.one.slice(0, 1).toUpperCase() + spec.one.slice(1) + " is removed.",
              )
            }
          >
            Remove
          </Button>
        )}
      </div>
    </form>
  );
}

function Said({ bit, kind }: { readonly bit: Bit; readonly kind: BitKind }) {
  const [first = "", ...rest] = BITS[kind].fields.map((f) => bit.words[f.key] ?? "");
  const small = [...rest, [bit.by, bit.date].filter(Boolean).join(", ")].filter(Boolean);
  return (
    <>
      <span>{first || "nothing written"}</span>
      {small.map((s) => (
        <small key={s}>{s}</small>
      ))}
    </>
  );
}

export function KinBits(props: KinBitsProps) {
  const { client, form, person, root } = props;
  const desk = "bits of " + form + "#" + person;
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        unsavedOf(client)
          .all()
          .filter((u) => u.form === desk)
          .map((u) => u.path[0] + "/" + u.path[1]),
      ),
  );
  const turn = (key: string, to: boolean) =>
    setOpen((was) => {
      const next = new Set(was);
      if (to) next.add(key);
      else next.delete(key);
      return next;
    });
  return (
    <>
      {KINDS.map((kind) => {
        const bits = bitsIn(root, person, kind);
        const fresh = kind + "/" + NEW;
        return (
          <section key={kind} className="com-bits" aria-label={BITS[kind].title}>
            <h3>{BITS[kind].title}</h3>
            <ul>
              {bits.map((bit) => {
                const key = kind + "/" + bit.id;
                return (
                  <li key={bit.id}>
                    {open.has(key) ? (
                      <BitEditor
                        {...props}
                        kind={kind}
                        bit={bit}
                        onDone={() => turn(key, false)}
                      />
                    ) : (
                      <button type="button" className="com-bit" onClick={() => turn(key, true)}>
                        <Said bit={bit} kind={kind} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {open.has(fresh) ? (
              <BitEditor
                {...props}
                kind={kind}
                bit={undefined}
                onDone={() => turn(fresh, false)}
              />
            ) : (
              <button type="button" className="zr-ff-add" onClick={() => turn(fresh, true)}>
                {BITS[kind].add}
              </button>
            )}
          </section>
        );
      })}
    </>
  );
}
