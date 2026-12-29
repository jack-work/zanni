import { useRef } from "react";

const MEANS: Record<string, string> = {
  wrong_kind: "is a value of the wrong kind",
  missing_field: "is missing",
  unknown_field: "is not a field August knows",
  misplaced_field: "does not belong here as the issue stands",
  too_long: "is too long",
  bad_proof: "is no proof August accepts here",
  wrong_key: "stands under another id than its own",
  duplicate_id: "is an id that two issues carry",
  dangling: "names something that is not there",
  lost_link: "and its parent do not name each other",
  open_child: "is closed while a child is open",
  cycle: "waits for itself in a ring",
  no_owner: "names no role that answers for it",
};

export function tellBroken(line: string): { readonly field: string; readonly says: string } {
  const [rule = "", ...rest] = line.split(" ");
  const field = rest.join(" ");
  return { field, says: MEANS[rule] ?? "breaks the rule: " + rule.replaceAll("_", " ") };
}

const nextPaint = () => new Promise((done) => requestAnimationFrame(done));

async function leadTo(pane: Element, path: readonly string[]): Promise<void> {
  pane
    .querySelectorAll<HTMLElement>(".zr-ff > h3 > [aria-expanded=false]")
    .forEach((b) => b.click());
  let found: Element | undefined;
  for (let deep = 1; deep <= path.length; deep++) {
    await nextPaint();
    const name = CSS.escape(path.slice(0, deep).join("."));
    const row = pane.querySelector(`.zr-ff-row[data-field="${name}"]`);
    if (!row) break;
    found = row;
    if (deep < path.length) {
      row.querySelector<HTMLElement>(":scope > .zr-ff-line > [aria-expanded=false]")?.click();
    }
  }
  if (!found) return;
  found.scrollIntoView({ block: "center" });
  found.classList.add("com-led");
  found.addEventListener("animationend", () => found.classList.remove("com-led"), { once: true });
}

interface BrokenProps {
  readonly lines: readonly string[];
  readonly at: () => readonly string[];
}

export function Broken({ lines, at }: BrokenProps) {
  const box = useRef<HTMLElement>(null);
  if (lines.length === 0) return null;
  const lead = (field: string) => {
    const pane = box.current?.parentElement;
    if (pane) void leadTo(pane, [...at(), ...field.split(".").filter(Boolean)]);
  };
  return (
    <section ref={box} className="com-broken" aria-label="What is broken">
      <p>August can not read this issue as it is. It shows what it last could read.</p>
      {lines.map((line) => {
        const { field, says } = tellBroken(line);
        return (
          <button key={line} type="button" onClick={() => lead(field)}>
            {(field || "This issue") + " " + says}
          </button>
        );
      })}
    </section>
  );
}
