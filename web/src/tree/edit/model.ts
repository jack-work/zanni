export interface When {
  date: string | null;
  place: string | null;
}

export type Cites = Record<string, string[]>;

export interface Person {
  id: string;
  name: string | null;
  given: string | null;
  middle?: string | null;
  family: string | null;
  maiden?: string | null;
  nickname?: string | null;
  sex?: string | null;
  born?: When;
  died?: When;
  living?: boolean | null;
  notes?: string | Note[] | null;
  sources?: string[];
  cites?: Cites;
  confidence?: Record<string, string>;
  aka?: { name: string; source: string }[];
}

export interface Note {
  text: string;
  cites?: string[];
  by?: string;
  date?: string;
}

export interface Union {
  id: string;
  partners: string[];
  children: string[];
  married?: When;
  sources?: string[];
  cites?: Cites;
}

export interface Source {
  id: string;
  kind: string;
  ref?: string | null;
  note?: string | null;
  where?: string | null;
  by?: string | null;
  date?: string | null;
}

export type CollectionKind = "household" | "branch" | "set";

export interface Collection {
  id: string;
  title: string;
  kind: CollectionKind;
  members?: string[];
  root?: string;
  note?: string | null;
  cites?: Cites;
}

export interface TreeDoc {
  version: number;
  root?: string;
  people: Person[];
  unions: Union[];
  sources: Source[];
  collections?: Collection[];
}

export const NAME_FIELDS = ["given", "middle", "family", "maiden", "nickname"] as const;
export type NameField = (typeof NAME_FIELDS)[number];
export type Names = Partial<Record<NameField, string | null>>;

export type Cite =
  { source: string } | { known: true } | { create: { kind: string; ref: string; note?: string } };

export type Join = { childOf: string } | { partnerOf: string } | { parentOf: string };

export type Edit =
  | { on: "person"; op: "change"; id: string; set: Names; cite: Cite }
  | { on: "person"; op: "note"; id: string; text: string; cite: Cite }
  | { on: "person"; op: "create"; names: Names; join: Join | null; cite: Cite }
  | { on: "person"; op: "remove"; id: string; cascade: boolean }
  | { on: "union"; op: "create"; partners: string[]; children: string[]; cite: Cite }
  | { on: "union"; op: "change"; id: string; partners: string[]; children: string[]; cite: Cite }
  | { on: "union"; op: "remove"; id: string }
  | {
      on: "collection";
      op: "create";
      title: string;
      kind: CollectionKind;
      members: string[];
      root: string | null;
    }
  | { on: "collection"; op: "remove"; id: string };

export type Rule =
  | "schema"
  | "unique"
  | "resolve"
  | "dangling"
  | "birth"
  | "cycle"
  | "orphan"
  | "removal"
  | "dates"
  | "cites"
  | "john"
  | "collections";

export const RULES: readonly Rule[] = [
  "schema",
  "unique",
  "resolve",
  "dangling",
  "birth",
  "cycle",
  "orphan",
  "removal",
  "dates",
  "cites",
  "john",
  "collections",
];

export interface Reason {
  rule: Rule | "apply" | "conflict" | "moved" | "endpoint" | "invented";
  path: string;
  message: string;
  fix?: Names;
  commit?: string;
}

export interface Me {
  user: string | null;
  name?: string;
  editor: boolean;
  writes: boolean;
  head?: string;
}

export interface Commit {
  sha: string;
  author: string;
  at: string;
  subject: string;
  revertOf?: string;
}

export interface Status {
  head: string;
  rendered: string | null;
  state: string;
  refusal?: string;
}

export type Answer =
  | { ok: true; sha: string; subject: string }
  | { ok: false; status: number; head?: string; commit?: string; reasons: Reason[] };

export type Probe =
  { state: "absent" } | { state: "out"; login: string } | { state: "in"; me: Me; logout: string };

export interface Endpoint {
  readonly name: string;
  me(): Promise<Probe>;
  tree(): Promise<{ head: string; doc: TreeDoc }>;
  status(): Promise<Status>;
  history(): Promise<Commit[]>;
  write(base: string, edit: Edit): Promise<Answer>;
  revert(base: string, sha: string): Promise<Answer>;
}

export const nameOf = (p: Pick<Person, NameField>): string =>
  [p.given || "?", p.middle, p.nickname ? `'${p.nickname}'` : null, p.family]
    .filter(Boolean)
    .join(" ");

export const shown = (p: Person | undefined, id: string): string => (p?.name ? p.name : id);
