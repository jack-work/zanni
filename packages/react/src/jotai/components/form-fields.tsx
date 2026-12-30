import { equal, getAt, isObject, type EditResult, type Json, type JsonObject, type Path, type Refusal, type Replica } from "figaro-forms";
import type { AriaClient, BoundFormState } from "figaro-forms/aria";
import { boundFormAtom } from "figaro-forms/aria/jotai";
import { refusalOf } from "figaro-forms/auth";
import { useAtomValue } from "jotai";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { unsavedOf, type Unsaved, type UnsavedEdits } from "../lib/unsaved";
import { Button } from "../../button";
import { draftIn, FIELD_KINDS, holdsSecret, isSecretKey, kindOf, nameProblem, pathProblem, readDraft, tellRefusal, withHeld, type FieldKind } from "../lib/form-edit";

const LONG = 80;
const OPEN_MOST = 8;
const DEEPEST = 6;
const KEYBOARD_MS = 350;
const TAP_MS = 400;
const CONFLICT = "conflict";
const NEW_FIELD = "a new field";

export interface FieldRule {
  readonly shut?: string;
  readonly note?: string;
  readonly parts?: boolean;
  readonly closed?: boolean;
  readonly open?: boolean;
  readonly name?: string;
  readonly plain?: boolean;
  readonly hidden?: boolean;
}

interface Desk {
  readonly always: (path: Path) => readonly string[];
  readonly origin: string | undefined;
  readonly form: string;
  readonly unsaved: UnsavedEdits;
  readonly keep: (path: Path, edit: Kept) => void;
  readonly rule: (path: Path) => FieldRule | undefined;
  readonly refusal: (path: Path) => Refusal | undefined;
  readonly set: (path: Path, value: Json) => Promise<EditResult>;
  readonly unset: (path: Path) => Promise<EditResult>;
}

const shutBy = (desk: Desk, path: Path): string | undefined => {
  const refused = desk.refusal(path);
  if (!refused) return desk.rule(path)?.shut;
  const { said, why } = tellRefusal(refused);
  const name = path[path.length - 1] ?? "";
  return desk.rule(path)?.shut ?? said + " (" + (why.includes(name) ? why : name + (why.startsWith("is ") ? " " : ": ") + why) + ")";
};

const keyOf = (path: Path): string => JSON.stringify(path);

function useLeaving(box: { readonly current: HTMLElement | null }, leave: () => void) {
  const now = useRef(leave);
  now.current = leave;
  useEffect(() => {
    const own = (e: Event) => !!box.current && e.composedPath().includes(box.current);
    let inside = false;
    let pressing = false;
    let clock: ReturnType<typeof setTimeout> | undefined;
    const down = (e: Event) => {
      clearTimeout(clock);
      inside = own(e);
      pressing = !inside;
    };
    const letGo = () => {
      clearTimeout(clock);
      clock = setTimeout(() => (pressing = false), TAP_MS);
    };
    const elsewhere = (e: Event) => {
      if (!own(e) && !(pressing && e.type === "focusin")) now.current();
    };
    const blur = (e: FocusEvent) => {
      if (own(e) && !inside && !pressing && e.relatedTarget === null && document.hasFocus()) now.current();
      inside = false;
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", letGo, true);
    document.addEventListener("pointercancel", letGo, true);
    document.addEventListener("click", elsewhere, true);
    document.addEventListener("focusin", elsewhere, true);
    document.addEventListener("focusout", blur, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", letGo, true);
      document.removeEventListener("pointercancel", letGo, true);
      document.removeEventListener("click", elsewhere, true);
      document.removeEventListener("focusin", elsewhere, true);
      document.removeEventListener("focusout", blur, true);
    };
  }, [box]);
}

interface InputProps {
  readonly name: string;
  readonly kind: FieldKind;
  readonly draft: string;
  readonly at: RefObject<HTMLTextAreaElement | null>;
  readonly about?: string;
  readonly onDraft: (draft: string) => void;
}

function ValueInput({ name, kind, draft, at, about, onDraft }: InputProps) {
  useLayoutEffect(() => {
    const field = at.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = Math.min(field.scrollHeight + 2, 420) + "px";
  }, [at, draft, kind]);
  if (kind === "nothing") return null;
  if (kind === "switch") {
    return (
      <div className="zr-ff-pair" role="group" aria-label={name}>
        {["true", "false"].map((word) => (
          <Button key={word} aria-pressed={draft === word} onClick={() => onDraft(word)}>
            {word}
          </Button>
        ))}
      </div>
    );
  }
  return (
    <textarea
      ref={at}
      className="zr-input"
      rows={1}
      aria-label={name}
      aria-describedby={about}
      data-code={kind === "json" || undefined}
      data-skip-autofocus=""
      inputMode={kind === "number" ? "decimal" : undefined}
      spellCheck={kind === "text"}
      autoCapitalize="off"
      value={draft}
      onChange={(e) => onDraft(e.target.value)}
    />
  );
}

function KindChoice({ kind, draft, onKind }: { kind: FieldKind; draft: string; onKind: (kind: FieldKind, draft: string) => void }) {
  return (
    <label>
      <span>kind</span>
      <select
        value={kind}
        onChange={(e) => {
          const next = e.target.value as FieldKind;
          onKind(next, next === "switch" ? String(draft.trim() === "true") : draft);
        }}
      >
        {Object.entries(FIELD_KINDS).map(([k, words]) => (
          <option key={k} value={k}>
            {words}
          </option>
        ))}
      </select>
    </label>
  );
}

type Kept = Pick<Unsaved, "kind" | "draft" | "said" | "why" | "base" | "removing">;
type Draft = Pick<Kept, "kind" | "draft">;

interface EditorProps {
  readonly name: string;
  readonly value: Json | undefined;
  readonly kept: Kept | undefined;
  readonly plain?: boolean;
  readonly onSave: (value: Json, kept: Draft) => void;
  readonly onRemove: () => void;
  readonly onLeft: (kept: Kept) => void;
  readonly onDone: () => void;
}

function FieldEditor({ name, value, kept, plain, onSave, onRemove, onLeft, onDone: onEnd }: EditorProps) {
  const [base, setBase] = useState(kept?.base ? kept.base.value : value);
  const [kind, setKind] = useState<FieldKind>(kept?.kind ?? (plain && value === undefined ? "text" : kindOf(value)));
  const [draft, setDraft] = useState(kept?.draft ?? draftIn(value));
  const [why, setWhy] = useState("");
  const [sure, setSure] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const label = useId();
  const [lines] = useState(() => kind === "json" || draft.includes("\n") || draft.length > LONG);
  const many = lines || kind === "json";
  const moved = !equal(base ?? null, value ?? null) || (base === undefined) !== (value === undefined);
  const touched = kind !== kindOf(base) || draft !== draftIn(base);

  const over = useRef(false);
  const onDone = () => {
    over.current = true;
    onEnd();
  };
  const left = useRef(() => {});
  left.current = () => {
    if (over.current || !touched) return;
    const read = readDraft(kind, draft);
    if (read.ok && !moved) return onSave(read.value as Json, { kind, draft });
    onLeft({ kind, draft, said: "This is not saved yet.", why: read.ok ? "" : read.why, ...(moved && { base: { value: base } }) });
  };
  useEffect(() => () => left.current(), []);

  const save = (anyway: boolean) => {
    if (!touched) return onDone();
    const read = readDraft(kind, draft);
    if (!read.ok) return setWhy(read.why);
    if (moved && !anyway) return;
    if (equal((value ?? null) as Json, read.value as Json) && value !== undefined) return onDone();
    over.current = true;
    onSave(read.value as Json, { kind, draft });
  };
  useLeaving(box, () => save(false));
  const type = (words: string) => {
    setDraft(words);
    setWhy("");
  };
  const turn = (to: FieldKind, words: string) => {
    setKind(to);
    type(words);
  };
  useEffect(() => {
    const at = field.current;
    if (!at) return;
    at.focus({ preventScroll: true });
    at.setSelectionRange(at.value.length, at.value.length);
    const clock = setTimeout(() => box.current?.scrollIntoView?.({ block: "nearest" }), KEYBOARD_MS);
    return () => clearTimeout(clock);
  }, []);

  return (
    <div
      ref={box}
      className="zr-ff-edit"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.stopPropagation();
          onDone();
        }
        if (e.key === "Enter" && e.target === field.current && (!many || e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          save(false);
        }
      }}
    >
      <ValueInput name={name} kind={kind} draft={draft} at={field} about={label} onDraft={type} />
      {why && (
        <p className="zr-ff-why" role="alert">
          {why}
        </p>
      )}
      {moved && (
        <div className="zr-ff-moved" role="alert">
          <p>{value === undefined ? "Somebody removed this meanwhile." : "Somebody changed this meanwhile. It is now:"}</p>
          {value !== undefined && <p className="zr-ff-now">{draftIn(value) || FIELD_KINDS[kindOf(value)]}</p>}
          <div className="zr-ff-pair">
            <Button onClick={() => save(true)}>Keep mine</Button>
            <Button
              onClick={() => {
                setBase(value);
                onDone();
              }}
            >
              Take theirs
            </Button>
          </div>
        </div>
      )}
      <div className="zr-ff-foot" id={label}>
        {!plain && <KindChoice kind={kind} draft={draft} onKind={turn} />}
        {!moved && (
          <Button size="compact" variant="accent" onClick={() => save(false)}>
            Save
          </Button>
        )}
        <Button size="compact" onClick={onDone}>
          Cancel
        </Button>
        {!moved && value !== undefined && (
          <Button size="compact" variant="quiet" onClick={() => {
              if (!sure) return setSure(true);
              over.current = true;
              onRemove();
            }}>
            {sure ? "Remove it, yes" : "Remove"}
          </Button>
        )}
      </div>
    </div>
  );
}

interface FieldProps {
  readonly desk: Desk;
  readonly path: Path;
  readonly value: Json | undefined;
  readonly onHold: (name: string, on: boolean) => void;
  readonly start?: boolean;
}

function Field({ desk, path, value, onHold, start = false }: FieldProps) {
  const name = path[path.length - 1] as string;
  const [editing, setEditing] = useState(start);
  const kept = useSyncExternalStore(desk.unsaved.subscribe, () => desk.unsaved.at(desk.form, path));
  const setKept = (edit: Kept | undefined) => (edit ? desk.keep(path, edit) : desk.unsaved.drop(desk.form, path));
  const [saving, setSaving] = useState(0);
  const [asked, setAsked] = useState(false);
  const secret = path.some(isSecretKey) || (!isObject(value) && holdsSecret(value));
  const [seen, setSeen] = useState(false);
  const small = isObject(value) && Object.keys(value).length <= OPEN_MOST;
  const [open, setOpen] = useState(desk.rule(path)?.open || (path.length < 2 && small && name !== "system") || desk.unsaved.under(desk.form, path) || desk.unsaved.under("new in " + desk.form, path));
  const rule = desk.rule(path);
  const shut = shutBy(desk, path);
  const [gone, setGone] = useState<{ readonly value: Json }>();
  const needed = editing || kept !== undefined || gone !== undefined || saving > 0;
  useEffect(() => onHold(name, needed), [onHold, name, needed]);
  const there = useRef(true);
  const own = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (kept) own.current?.scrollIntoView?.({ block: "center" });
  }, []);
  useEffect(() => {
    there.current = true;
    return () => {
      there.current = false;
    };
  }, []);

  const save = async (next: Json, draft: Draft) => {
    const base = { value };
    setEditing(false);
    setKept(undefined);
    setSaving((n) => n + 1);
    const got = await desk.set(path, next);
    if (there.current) setSaving((n) => n - 1);
    if (got.ok) return;
    const meanwhile = got.refusal.kind === CONFLICT;
    setKept({ ...draft, ...tellRefusal(got.refusal), ...(meanwhile && { base }) });
    if (meanwhile && there.current) setEditing(true);
  };
  const remove = async () => {
    if (value === undefined) return;
    onHold(name, true);
    setEditing(false);
    setKept(undefined);
    setGone({ value });
    const got = await desk.unset(path);
    if (got.ok) return;
    setGone(undefined);
    setKept({ kind: kindOf(value), draft: draftIn(value), ...tellRefusal(got.refusal), removing: true });
  };
  const leave = () => {
    setEditing(false);
    setKept(undefined);
  };
  const putBack = () => {
    if (!gone) return;
    setGone(undefined);
    void save(gone.value, { kind: kindOf(gone.value), draft: draftIn(gone.value) });
  };
  const stands = desk.always(path.slice(0, -1)).includes(name);
  const label = rule?.name ?? name;
  if (rule?.hidden || (value === undefined && !needed && !stands)) return null;
  if (gone && value === undefined) {
    return (
      <div className="zr-ff-row zr-ff-gone">
        <span className="zr-ff-name">{label + " is removed."}</span>
        <Button size="compact" onClick={putBack}>
          Put it back
        </Button>
      </div>
    );
  }

  const parts = path.length >= DEEPEST ? undefined : isObject(value) ? value : value === undefined && desk.always(path).length > 0 ? {} : undefined;
  const text = draftIn(value);
  return (
    <div ref={own} className="zr-ff-row" data-field={path.join(".")} data-saving={saving > 0 || undefined} data-shut={!!shut || undefined}>
      <div className="zr-ff-line">
        {parts ? (
          <button type="button" className="zr-ff-name" aria-expanded={open} onClick={() => setOpen(!open)}>
            <span className="zr-ff-caret" aria-hidden="true" />
            {label}
            {!rule?.plain && <span className="zr-ff-count">{Object.keys(parts).length}</span>}
          </button>
        ) : (
          <span className="zr-ff-name">{label}</span>
        )}
        {saving > 0 && <span className="zr-ff-saving">saving</span>}
        {parts && open && !shut && !rule?.parts && !rule?.plain && !editing && (
          <button type="button" className="zr-ff-whole" onClick={() => setEditing(true)}>
            {!isSecretKey(name) && holdsSecret(value) ? "as JSON, with its secrets" : "as JSON"}
          </button>
        )}
      </div>
      {editing ? (
        <>
          {rule?.note && <p className="zr-ff-note">{rule.note}</p>}
          <FieldEditor name={label} value={value} kept={kept} plain={rule?.plain} onSave={(v, d) => void (rule?.plain && v === "" ? (value === undefined ? leave() : remove()) : save(v, d))} onRemove={() => void remove()} onLeft={setKept} onDone={leave} />
        </>
      ) : (
        !parts &&
        (seen || !secret ? (
          <button
            type="button"
            className="zr-ff-value"
            data-kind={kindOf(value)}
            aria-label={(shut ? "" : "Edit ") + label}
            onClick={() => {
              if (shut) return setAsked(!asked);
              setEditing(true);
            }}
          >
            {text || <i>{value === undefined && stands ? "not known" : value === "" ? "empty" : isObject(value) ? "{}" : "nothing"}</i>}
          </button>
        ) : (
          <button type="button" className="zr-ff-value" onClick={() => setSeen(true)}>
            <i>{isSecretKey(name) ? "not shown, tap to see it" : "holds a secret, tap to see it"}</i>
          </button>
        ))
      )}
      {shut && asked && <p className="zr-ff-why">{shut}</p>}
      {kept && !editing && (
        <div className="zr-ff-refused" role="alert">
          <p className="zr-ff-why">{kept.removing ? "This field was not removed." : kept.said}</p>
          {kept.draft && !kept.removing && (seen || !secret) && <p className="zr-ff-wrote">{"You wrote: " + kept.draft}</p>}
          {kept.why && <p className="zr-ff-small">{kept.why}</p>}
          <div className="zr-ff-pair">
            <Button size="compact" onClick={() => (kept.removing ? void remove() : setEditing(true))}>
              Try again
            </Button>
            <Button size="compact" onClick={() => setKept(undefined)}>
              Let it be
            </Button>
          </div>
        </div>
      )}
      {parts && open && (
        <div className="zr-ff-in">
          <Rows desk={desk} path={path} part={parts} />
        </div>
      )}
    </div>
  );
}

interface AddProps extends RowsProps {
  readonly start?: boolean;
  readonly deep?: boolean;
  readonly onEnd?: () => void;
}

function AddField({ desk, path, part, start = false, deep = false, onEnd }: AddProps) {
  const drawer = "new in " + desk.form;
  const [left] = useState(() => desk.unsaved.at(drawer, [...path, NEW_FIELD]));
  const words = left ? (JSON.parse(left.draft) as { name: string; draft: string }) : { name: "", draft: "" };
  const [open, setOpen] = useState(start || left !== undefined);
  const [name, setName] = useState(words.name);
  const [kind, setKind] = useState<FieldKind>(left?.kind ?? "text");
  const [draft, setDraft] = useState(words.draft);
  const [why, setWhy] = useState(left?.why ?? "");
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLFormElement>(null);
  const there = useRef(true);
  const keep = (told: string) => {
    const edit = { form: drawer, path: [...path, NEW_FIELD], kind, draft: JSON.stringify({ name, draft }) };
    desk.unsaved.keep({ ...edit, said: "This is not saved yet.", why: told, ...(desk.origin !== undefined && { origin: desk.origin }) });
  };
  const leaving = useRef(() => {});
  leaving.current = () => {
    if (open && !busy && (name.trim() || draft.trim())) keep("");
  };
  useEffect(() => {
    there.current = true;
    desk.unsaved.drop(drawer, [...path, NEW_FIELD]);
    return () => {
      there.current = false;
      leaving.current();
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const clock = setTimeout(() => box.current?.scrollIntoView?.({ block: "nearest" }), KEYBOARD_MS);
    return () => clearTimeout(clock);
  }, [open]);
  const shut = () => {
    setOpen(false);
    setName("");
    setKind("text");
    setDraft("");
    setWhy("");
    onEnd?.();
  };
  if (!open) {
    return (
      <button type="button" className="zr-ff-add" onClick={() => setOpen(true)}>
        Add field
      </button>
    );
  }
  const add = async () => {
    const key = name.trim();
    const to = [...path, ...(deep ? key.split(".") : [key])];
    const taken = deep && getAt(part, to.slice(path.length)) !== undefined ? "There is a field of this name already." : "";
    const bad = deep ? pathProblem(key) || shutBy(desk, to) || taken : nameProblem(key, part) || shutBy(desk, to);
    if (bad) return setWhy(bad);
    const read = readDraft(kind, draft);
    if (!read.ok) return setWhy(read.why);
    setBusy(true);
    const got = await desk.set(to, read.value as Json);
    const told = got.ok ? "" : tellRefusal(got.refusal).said + " " + tellRefusal(got.refusal).why;
    if (!there.current) return got.ok ? undefined : keep(told);
    setBusy(false);
    if (got.ok) shut();
    else setWhy(told);
  };
  return (
    <form
      ref={box}
      className="zr-ff-edit zr-ff-new"
      aria-label="A new field"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void add();
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        const long = kind === "json" || draft.includes("\n") || draft.length > LONG;
        if (e.key === "Enter" && e.target === field.current && !e.shiftKey && (!long || e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          if (!busy) void add();
        }
        if (e.key !== "Escape") return;
        e.stopPropagation();
        shut();
      }}
    >
      <input
        className="zr-input"
        aria-label="Name of the new field"
        placeholder="name"
        autoFocus
        autoCapitalize="off"
        spellCheck={false}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setWhy("");
        }}
      />
      <ValueInput name="Value of the new field" kind={kind} draft={draft} at={field} onDraft={setDraft} />
      {why && (
        <p className="zr-ff-why" role="alert">
          {why}
        </p>
      )}
      <div className="zr-ff-foot">
        <KindChoice
          kind={kind}
          draft={draft}
          onKind={(to, words) => {
            setKind(to);
            setDraft(words);
          }}
        />
        <Button type="submit" size="compact" variant="accent" disabled={busy}>
          {busy ? "Adding" : "Add"}
        </Button>
        <Button size="compact" onClick={shut}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

interface RowsProps {
  readonly desk: Desk;
  readonly path: Path;
  readonly part: JsonObject;
}

function Rows({ desk, path, part }: RowsProps) {
  const [held, setHeld] = useState<ReadonlySet<string>>(new Set());
  const before = useRef<readonly string[]>([]);
  const always = desk.always(path);
  const names = withHeld([...always, ...Object.keys(part).filter((k) => !always.includes(k))], held, before.current);
  for (const name of desk.unsaved.namesIn(desk.form, path)) if (!names.includes(name)) names.push(name);
  useEffect(() => {
    before.current = names;
  });
  const [hold] = useState(() => (name: string, on: boolean) => {
    setHeld((was) => {
      if (was.has(name) === on) return was;
      const next = new Set(was);
      if (on) next.add(name);
      else next.delete(name);
      return next;
    });
  });
  const closed = desk.rule(path)?.closed || (path.length > 0 && shutBy(desk, path) !== undefined);
  return (
    <>
      {names.map((k) => (
        <Field key={k} desk={desk} path={[...path, k]} value={Object.hasOwn(part, k) ? part[k] : undefined} onHold={hold} />
      ))}
      {!closed && <AddField desk={desk} path={path} part={part} />}
    </>
  );
}

const READING = { loading: "Reading the form.", gone: "This form is gone.", failed: "This form can not be read", incompatible: "This page is too old for this form. Load it again." };

export interface FormFieldsProps {
  readonly client: AriaClient;
  readonly form: string;
  readonly title: string;
  readonly note?: string;
  readonly origin?: string;
  readonly at?: (root: JsonObject) => Path;
  readonly rule?: (path: Path) => FieldRule | undefined;
  readonly always?: (path: Path) => readonly string[];
}

const NONE: readonly string[] = [];

async function write(client: AriaClient, form: string, edit: (r: Replica) => Promise<EditResult>): Promise<EditResult> {
  const replica = client.forms.retain(form);
  try {
    return await edit(replica);
  } finally {
    client.forms.release(form);
  }
}

type DeskWish = Pick<FormFieldsProps, "origin" | "rule" | "always">;

function deskOf(client: AriaClient, form: string, state: BoundFormState, { origin, rule, always }: DeskWish): Desk {
  const unsaved = unsavedOf(client);
  return {
    origin,
    form,
    unsaved,
    keep: (path, edit) => unsaved.keep({ ...edit, form, path, ...(origin !== undefined && { origin }) }),
    rule: (path) => rule?.(path),
    always: (path) => always?.(path) ?? NONE,
    refusal: (path) => refusalOf(state.access, path),
    set: (path, value) => write(client, form, (r) => r.set(path, value)),
    unset: (path) => write(client, form, (r) => r.unset(path)),
  };
}

export function FormFields({ client, form, title, note, origin, at, rule, always }: FormFieldsProps) {
  const state = useAtomValue(boundFormAtom(client, form));
  const [open, setOpen] = useState(true);
  const root = state.root;
  const base = at?.(root) ?? [];
  const part = getAt(root, base);
  const desk = deskOf(client, form, state, { origin, rule, always });
  const fields = isObject(part) ? part : undefined;
  const waits = state.phase !== "ready" && Object.keys(fields ?? {}).length === 0;
  const away = !waits && (state.phase !== "ready" || state.freshness === "stale");
  return (
    <section className="zr-ff" aria-label={title} data-form={form}>
      <h3>
        <button type="button" className="zr-ff-name" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="zr-ff-caret" aria-hidden="true" />
          {title}
        </button>
      </h3>
      {open && note && <p className="zr-ff-note">{note}</p>}
      {open && waits && <p className="zr-ff-note">{state.phase === "failed" && state.error ? READING.failed + ": " + state.error : READING[state.phase as keyof typeof READING]}</p>}
      {open && away && <p className="zr-ff-note">There is no connection. What you change is sent when it is back.</p>}
      {open && state.access?.mode === "read" && <p className="zr-ff-note">You may read this form, not change it.</p>}
      {open && !waits && fields && <Rows key={keyOf(base)} desk={desk} path={base} part={fields} />}
    </section>
  );
}

interface OneProps {
  readonly client: AriaClient;
  readonly form: string;
  readonly onDone: () => void;
}

export function FormField({ client, form, path, onDone }: OneProps & { readonly path: Path }) {
  const state = useAtomValue(boundFormAtom(client, form));
  const held = useRef(false);
  const hold = (_name: string, on: boolean) => {
    if (held.current && !on) onDone();
    held.current = on;
  };
  return (
    <div className="zr-ff">
      <Field desk={deskOf(client, form, state, {})} path={path} value={getAt(state.root, path)} onHold={hold} start />
      <Button size="compact" variant="quiet" onClick={onDone}>
        Back to the form
      </Button>
    </div>
  );
}

export function NewField({ client, form, onDone }: OneProps) {
  const state = useAtomValue(boundFormAtom(client, form));
  return (
    <div className="zr-ff">
      <AddField desk={deskOf(client, form, state, {})} path={[]} part={state.root} start deep onEnd={onDone} />
    </div>
  );
}
