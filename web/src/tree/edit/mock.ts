import { apply, revertOf, type Who } from "./apply";
import { check } from "./check";
import type { Commit, Edit, Reason, TreeDoc } from "./model";

interface Stored extends Commit {
  before: TreeDoc;
  after: TreeDoc;
}

export interface MockSetup {
  doc: TreeDoc;
  user: string | null;
  editors: readonly string[];
  now?: () => Date;
  delay?: number;
  writes?: boolean;
  store?: "up" | "down";
  origin?: string;
}

export interface Ask {
  body?: string;
  type?: string;
  origin?: string;
}

const LIMIT = 64 * 1024;

export interface Wire {
  status: number;
  body: unknown;
}

export interface MockServer {
  handle(method: string, path: string, ask?: Ask): Wire;
  signIn(who: string | null): void;
  fetch: typeof fetch;
}

const short = (sha: string) => sha.slice(0, 7);
const clock = (at: string) => at.slice(11, 16);
const KINDS = new Set(["person", "union", "collection"]);

export function mockServer(setup: MockSetup): MockServer {
  const now = setup.now ?? (() => new Date());
  const log: Stored[] = [];
  let made = 0;
  const sha = () => `c0de${(made++).toString(16).padStart(3, "0")}${"0".repeat(33)}`;
  log.push({
    sha: sha(),
    author: "import",
    at: now().toISOString(),
    subject: "The tree as it stood",
    before: setup.doc,
    after: setup.doc,
  });
  const head = () => log[log.length - 1]!;
  let user = setup.user;
  const who = (): Who => ({ user: user ?? "", date: now().toISOString().slice(0, 10) });
  const commit = (after: TreeDoc, subject: string, revert?: string): Wire => {
    const c: Stored = {
      sha: sha(),
      author: user ?? "",
      at: now().toISOString(),
      subject,
      before: head().after,
      after,
    };
    if (revert) c.revertOf = revert;
    log.push(c);
    return { status: 200, body: { sha: c.sha, subject, head: c.sha } };
  };
  const touched = (c: Stored, id: string) =>
    (["people", "unions", "sources", "collections"] as const).some((kind) => {
      const a = (c.before[kind] ?? []).find((r) => r.id === id);
      const b = (c.after[kind] ?? []).find((r) => r.id === id);
      return JSON.stringify(a) !== JSON.stringify(b);
    });
  const blocker = (since: number, id: string): Stored | undefined =>
    log
      .slice(since + 1)
      .reverse()
      .find((c) => touched(c, id));
  const named = (c: Stored) => `${short(c.sha)} (${c.author}, ${clock(c.at)})`;
  const refused = (reasons: Reason[]): Wire => ({ status: 422, body: { reasons } });

  const write = (kind: string, body: Record<string, unknown>): Wire => {
    const { base, ...rest } = body;
    if (typeof rest.op !== "string")
      return { status: 400, body: { error: "bad-request", message: "A write names its op." } };
    if (base !== head().sha) return { status: 409, body: { head: head().sha } };
    const was = head().after;
    const done = apply(was, { on: kind, ...rest } as Edit, who());
    const reasons = done.reasons.length ? done.reasons : check(done.doc, was);
    return reasons.length ? refused(reasons) : commit(done.doc, done.subject);
  };

  const revert = (target: string, body: Record<string, unknown>): Wire => {
    if (body.base !== head().sha) return { status: 409, body: { head: head().sha } };
    const i = log.findIndex((c) => c.sha === target);
    const c = log[i];
    if (!c || i === 0)
      return refused([
        {
          rule: "apply",
          path: target,
          message: `${short(target)} is not an edit that can be undone.`,
        },
      ]);
    const was = head().after;
    const back = revertOf(was, c.before, c.after);
    if (back.clash) {
      const by = blocker(i, back.clash) ?? head();
      return {
        status: 409,
        body: {
          head: head().sha,
          commit: by.sha,
          reasons: [
            {
              rule: "conflict",
              path: back.clash,
              commit: by.sha,
              message:
                `The undo does not apply cleanly: ${named(by)} changed ` +
                `${was.people.find((p) => p.id === back.clash)?.name || back.clash} after it. ` +
                `Undo ${short(by.sha)} first.`,
            },
          ],
        },
      };
    }
    const reasons = check(back.doc, c.before).map((r) => {
      const by = blocker(i, r.path.split(".")[0]!);
      return by
        ? {
            ...r,
            commit: by.sha,
            message: `${r.message} ${named(by)} relies on it: undo ${short(by.sha)} first.`,
          }
        : r;
    });
    return reasons.length ? refused(reasons) : commit(back.doc, `Revert "${c.subject}"`, c.sha);
  };

  const handle = (method: string, path: string, ask: Ask = {}): Wire => {
    const route = path.replace(/^.*?\/_edit\//, "").replace(/\?.*$/, "");
    if (user == null) return { status: 401, body: { error: "sign-in" } };
    if (!setup.editors.includes(user))
      return { status: 403, body: { error: "not-an-editor" } };
    if (method === "GET") {
      if (route === "me")
        return {
          status: 200,
          body: {
            user,
            name: user,
            editor: true,
            writes: setup.writes !== false,
            head: head().sha,
          },
        };
      if (route === "tree") return { status: 200, body: { head: head().sha, doc: head().after } };
      if (route === "status")
        return {
          status: 200,
          body: {
            data: { sha: head().sha, state: "accepted" },
            page: { sha: head().sha, state: "rendered" },
          },
        };
      if (route === "history")
        return {
          status: 200,
          body: {
            commits: log
              .slice(-50)
              .reverse()
              .map(({ sha, author, at, subject, revertOf }) => ({
                sha,
                author,
                at,
                subject,
                ...(revertOf ? { revertOf } : {}),
              })),
          },
        };
      return { status: 404, body: { error: "not-found" } };
    }
    if (method !== "POST") return { status: 405, body: { error: "method" } };
    if (ask.origin && setup.origin && ask.origin !== setup.origin)
      return { status: 403, body: { error: "origin" } };
    if (!(ask.type ?? "").startsWith("application/json"))
      return { status: 415, body: { error: "json-only" } };
    if ((ask.body ?? "").length > LIMIT) return { status: 413, body: { error: "too-big" } };
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(ask.body ?? "") as Record<string, unknown>;
    } catch {
      return { status: 400, body: { error: "bad-request", message: "The body is not JSON." } };
    }
    if (payload == null || typeof payload !== "object" || typeof payload.base !== "string")
      return { status: 400, body: { error: "bad-request", message: "A write names its base." } };
    if (setup.writes === false) return { status: 503, body: { error: "read-only" } };
    if (setup.store === "down") return { status: 502, body: { error: "store" } };
    if (route.startsWith("revert/")) return revert(decodeURIComponent(route.slice(7)), payload);
    if (KINDS.has(route)) return write(route, payload);
    return { status: 404, body: { error: "not-found" } };
  };

  const fetchLike = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init.headers);
    const wire = handle(init.method ?? "GET", url, {
      ...(typeof init.body === "string" ? { body: init.body } : {}),
      type: headers.get("content-type") ?? "",
    });
    const copy = JSON.parse(JSON.stringify(wire.body)) as unknown;
    await new Promise((done) => setTimeout(done, setup.delay ?? 0));
    return new Response(JSON.stringify(copy), {
      status: wire.status,
      headers: { "content-type": "application/json", "cache-control": "private, no-store" },
    });
  };
  return { handle, fetch: fetchLike as typeof fetch, signIn: (who) => (user = who) };
}
