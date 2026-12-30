export interface RepoInfo {
  readonly id: string;
  readonly title: string;
  readonly branch: string;
  readonly head: string;
}
export interface Ref {
  readonly name: string;
  readonly kind: "branch" | "tag" | "remote";
  readonly sha: string;
  readonly subject?: string;
  readonly time?: number;
}
export interface Refs {
  readonly branch: string;
  readonly head: string;
  readonly refs: readonly Ref[];
}
export interface Commit {
  readonly sha: string;
  readonly short: string;
  readonly author: string;
  readonly time: number;
  readonly subject: string;
}
export interface Tree {
  readonly sha: string;
  readonly commit?: Commit;
  readonly entries: readonly {
    readonly path: string;
    readonly size: number;
    readonly mode?: string;
  }[];
}
export interface Change {
  readonly path: string;
  readonly status: string;
  readonly additions: number | null;
  readonly deletions: number | null;
  readonly binary: boolean;
  readonly renamedFrom?: string;
}
export interface Span {
  readonly base?: Commit;
  readonly head?: Commit;
  readonly count: number;
  readonly files: readonly Change[];
}
export interface FileText {
  readonly path: string;
  readonly size: number;
  readonly kind: string;
  readonly text?: string;
  readonly truncated?: boolean;
}
export interface Sides {
  readonly before: string;
  readonly after: string;
  readonly binary: boolean;
}

export type Get = (path: string) => Promise<unknown>;

const WORDS: Record<number, string> = {
  0: "You are signed out. Sign in again and reload.",
  401: "You are signed out. Sign in again and reload.",
  403: "This is closed to you.",
  404: "It is not here, or it is closed to you.",
};

export const overHttp =
  (base: string): Get =>
  async (path) => {
    const url = base.replace(/\/$/, "") + "/" + path;
    const got = await fetch(url, { credentials: "same-origin", redirect: "manual" }).catch(() => {
      throw new Error("The machine that holds the repositories can not be reached.");
    });
    if (!got.ok) throw new Error(WORDS[got.status] ?? "No answer (" + got.status + ").");
    return got.json();
  };

export class RepoCalls {
  private readonly asked = new Map<string, Promise<unknown>>();

  constructor(private readonly get: Get) {}

  repos = () => this.ask<readonly RepoInfo[]>("repos");
  refs = async (id: string): Promise<Refs> => {
    const got = await this.of<Refs>(id, "refs", {});
    return { ...got, refs: got.refs ?? [] };
  };
  tree = async (id: string, rev: string): Promise<Tree> => {
    const got = await this.of<Tree>(id, "tree", { rev });
    return { ...got, entries: got.entries ?? [] };
  };
  file = (id: string, rev: string, path: string) => this.of<FileText>(id, "file", { rev, path });
  span = async (id: string, span: string): Promise<Span> => {
    const got = await this.of<Span>(id, "span", { span });
    return { ...got, files: got.files ?? [] };
  };
  diff = (id: string, span: string, path: string, from?: string) =>
    this.of<Sides>(id, "diff", { span, path, ...(from && { from }) });

  forget(): void {
    this.asked.clear();
  }

  private of<T>(id: string, call: string, query: Record<string, string>): Promise<T> {
    const words = new URLSearchParams(query).toString();
    return this.ask<T>("r/" + encodeURIComponent(id) + "/" + call + (words && "?" + words));
  }

  private ask<T>(path: string): Promise<T> {
    const before = this.asked.get(path);
    if (before) return before as Promise<T>;
    const now = this.get(path);
    this.asked.set(path, now);
    now.catch(() => this.asked.delete(path));
    return now as Promise<T>;
  }
}
