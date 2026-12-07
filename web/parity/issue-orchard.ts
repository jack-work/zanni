export interface Orchard {
  readonly roots: string;
  readonly forms: Record<string, Record<string, unknown>>;
  readonly deepest: string;
}

const STATUSES = ["claimed", "in-progress", "handoff", "pr-open", "done"] as const;

export const orchardForm = (n: number): string => "@c0ffee" + String(n).padStart(26, "0");

// An invented praxis forest in the shape ebac's sync writes (test/fixtures/issue-trees/orchard.json): one roots form,
// issue forms with a nested praxis key and gh, children[] entries carrying id and form.
export function makeOrchard(o: { issues: number; roots: number; levels: number }): Orchard {
  const forms: Orchard["forms"] = {};
  const rows: Record<string, unknown>[] = [];
  let next = 1;
  let deepest = "";
  const day = (i: number): string => new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString().replace(".000", "");
  for (let r = 0; r < o.roots; r++) {
    const quota = Math.floor(o.issues / o.roots) + (r < o.issues % o.roots ? 1 : 0);
    const levels: number[][] = [[next++]];
    let left = quota - 1;
    for (let d = 1; d < o.levels && left > 0; d++) {
      const want = d === o.levels - 1 ? left : Math.max(1, Math.min(left - (o.levels - 1 - d), Math.ceil((quota - 1) / (o.levels - 1))));
      levels.push(Array.from({ length: want }, () => next++));
      left -= want;
    }
    const parentOf = new Map<number, number>();
    const kidsOf = new Map<number, number[]>();
    for (let d = 1; d < levels.length; d++)
      levels[d]!.forEach((n, i) => {
        const up = levels[d - 1]![i % levels[d - 1]!.length]!;
        parentOf.set(n, up);
        kidsOf.set(up, [...(kidsOf.get(up) ?? []), n]);
      });
    for (const n of levels.flat()) {
      const kids = kidsOf.get(n) ?? [];
      const up = parentOf.get(n);
      const k = up === undefined ? 0 : kidsOf.get(up)!.indexOf(n) + 1;
      const status = kids.length > 0 ? "split" : STATUSES[n % STATUSES.length]!;
      forms[orchardForm(n)] = {
        gh: { kind: "issue", number: n, state: "OPEN", title: "Orchard " + n, author: "example-bot", updated_at: day(n) },
        praxis: {
          number: n,
          id: "c0ffee" + String(n).padStart(6, "0"),
          topic: "Orchard " + r,
          k,
          n: kids.length || (up === undefined ? 1 : kidsOf.get(up)!.length),
          parent: up ?? 0,
          ...(up === undefined ? {} : { parent_form: orchardForm(up) }),
          summary: "Invented piece " + n,
          delivers: "Invented result " + n,
          contract: "",
          status,
          assignee: "",
          prs: [],
          children: kids.map((c, i) => ({ number: c, k: i + 1, summary: "Invented piece " + c, status: STATUSES[c % STATUSES.length], id: "c0ffee" + String(c).padStart(6, "0"), form: orchardForm(c) })),
        },
      };
    }
    const top = levels[0]![0]!;
    rows.push({ form: orchardForm(top), topic: "Orchard " + r, status: "split", updated_at: day(top) });
    deepest = orchardForm(levels[levels.length - 1]![0]!);
  }
  rows.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  const roots = orchardForm(999_999);
  forms[roots] = { rows };
  return { roots, forms, deepest };
}

export function makeWideIssue(children: number): Orchard {
  const forms: Orchard["forms"] = {};
  const top = orchardForm(1);
  const kid = (i: number): string => orchardForm(10 + i);
  forms[top] = {
    praxis: {
      number: 1,
      topic: "Wide",
      k: 0,
      n: children,
      status: "split",
      summary: "Invented issue with many pieces",
      children: Array.from({ length: children }, (_, i) => ({ number: 10 + i, k: i + 1, summary: "Invented piece " + i, status: "claimed", form: kid(i) })),
    },
  };
  for (let i = 0; i < children; i++) forms[kid(i)] = { praxis: { number: 10 + i, topic: "Wide", k: i + 1, n: children, parent_form: top, status: "claimed", summary: "Invented piece " + i } };
  const roots = orchardForm(999_999);
  forms[roots] = { rows: [{ form: top, topic: "Wide", status: "split", updated_at: "2026-11-01T00:00:00Z" }] };
  return { roots, forms, deepest: kid(children - 1) };
}
