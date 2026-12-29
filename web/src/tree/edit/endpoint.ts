import type { Answer, Commit, Endpoint, Edit, Probe, Reason, Status, TreeDoc } from "./model";

export interface HttpSetup {
  base: string;
  login: (back: string) => string;
  logout: (back: string) => string;
  here: () => string;
  fetch?: typeof fetch;
  name?: string;
}

type Body = Record<string, unknown>;

const short = (sha: string) => sha.slice(0, 7);

function reasonsOf(list: unknown[]): Reason[] {
  return list.map((raw) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const out: Reason = {
      rule: String(r.rule ?? "apply") as Reason["rule"],
      path: String(r.path ?? r.at ?? ""),
      message: String(r.message ?? r.text ?? r.rule ?? "Refused."),
    };
    if (r.fix && typeof r.fix === "object") out.fix = r.fix as Reason["fix"];
    if (typeof r.commit === "string") out.commit = r.commit;
    return out;
  });
}

export class ReadFailed extends Error {
  constructor(readonly answer: Answer) {
    super(answer.ok ? "" : (answer.reasons[0]?.message ?? "The edit service did not answer."));
  }
}

export const readFailure = (e: unknown): string =>
  e instanceof ReadFailed ? e.message : "The edit service did not answer.";

export function answerOf(status: number, body: Body | null): Answer {
  const sha = body && (typeof body.sha === "string" ? body.sha : body.head);
  if (status >= 200 && status < 300 && typeof sha === "string")
    return { ok: true, sha, subject: String(body?.subject ?? "") };
  const head = typeof body?.head === "string" ? body.head : undefined;
  const commit = typeof body?.commit === "string" ? body.commit : undefined;
  const fail = (reasons: Reason[]): Answer => ({
    ok: false,
    status,
    reasons,
    ...(head ? { head } : {}),
    ...(commit ? { commit } : {}),
  });
  if (Array.isArray(body?.reasons) && body.reasons.length) return fail(reasonsOf(body.reasons));
  const error = typeof body?.error === "string" ? body.error : "";
  const say = (rule: Reason["rule"], message: string) => fail([{ rule, path: error, message }]);
  if (status === 409 && commit)
    return say("conflict", `The undo does not apply cleanly: ${short(commit)} changed it since.`);
  if (status === 409)
    return say(
      "moved",
      `Someone saved since this opened${head ? ` (master is now at ${short(head)})` : ""}. ` +
        "The tree has been reloaded: check and save again.",
    );
  const told = typeof body?.message === "string" ? body.message : null;
  if (status === 401) return say("endpoint", "You are signed out. Sign in again to save.");
  if (status === 403 && error === "origin")
    return say("endpoint", "The edit service refused a save from this page's address.");
  if (status === 403) return say("endpoint", "This account may read the tree but not edit it.");
  if (status === 400) return say("endpoint", told ?? "The edit service could not read the change.");
  if (status === 413) return say("endpoint", "The change is too big to send.");
  if (status === 502)
    return say("endpoint", "The edit service could not reach the tree's store. Nothing was saved.");
  if (status === 503 && error === "read-only")
    return say("endpoint", "Editing is not open yet. Nothing was saved.");
  if (status === 0) return say("endpoint", "The edit service did not answer.");
  return say("endpoint", `The edit service answered ${status}.`);
}

export function statusOf(body: Body): Status {
  const data = (body.data ?? {}) as Body;
  const page = (body.page ?? {}) as Body;
  const head = String(body.head ?? data.sha ?? "");
  const rendered = (body.rendered ?? page.sha ?? null) as string | null;
  const state = String(page.state ?? data.state ?? "");
  const out: Status = { head, rendered, state };
  if (data.state === "refused") out.refusal = "tree-data refused it";
  else if (page.state === "failed") out.refusal = "the page did not render";
  if (typeof body.refusal === "string") out.refusal = body.refusal;
  return out;
}

export function httpEndpoint(setup: HttpSetup): Endpoint {
  const go = setup.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const url = (path: string) => `${setup.base.replace(/\/$/, "")}/_edit/${path}`;
  const credentials: RequestCredentials = setup.base ? "include" : "same-origin";
  const call = async (path: string, payload?: Body) => {
    const res = await go(url(path), {
      method: payload ? "POST" : "GET",
      credentials,
      redirect: "manual",
      headers: {
        accept: "application/json",
        ...(payload ? { "content-type": "application/json" } : {}),
      },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    const type = res.headers.get("content-type") ?? "";
    const body = type.includes("json")
      ? ((await res.json().catch(() => null)) as Body | null)
      : null;
    return { status: res.status, body };
  };
  const send = async (path: string, payload: Body): Promise<Answer> => {
    try {
      const { status, body } = await call(path, payload);
      return answerOf(status, body);
    } catch {
      return answerOf(0, null);
    }
  };
  const read = async (path: string): Promise<Body> => {
    const { status, body } = await call(path);
    if (status !== 200 || !body) throw new ReadFailed(answerOf(status, body));
    return body;
  };
  return {
    name: setup.name ?? "http",
    me: async (): Promise<Probe> => {
      try {
        const { status, body } = await call("me");
        const logout = setup.logout(setup.here());
        if (status === 401 && body) return { state: "out", login: setup.login(setup.here()) };
        if (status === 403 && body?.error === "not-an-editor")
          return { state: "in", me: { user: null, editor: false, writes: false }, logout };
        if (status === 200 && body && typeof body.user === "string")
          return {
            state: "in",
            me: {
              user: body.user,
              ...(typeof body.name === "string" && body.name ? { name: body.name } : {}),
              editor: body.editor === true,
              writes: body.writes !== false,
              ...(typeof body.head === "string" ? { head: body.head } : {}),
            },
            logout,
          };
      } catch {
        return { state: "absent" };
      }
      return { state: "absent" };
    },
    tree: async () => {
      const body = await read("tree");
      return { head: String(body.head), doc: body.doc as TreeDoc };
    },
    status: async () => statusOf(await read("status")),
    history: async () => ((await read("history")).commits ?? []) as Commit[],
    write: (base: string, edit: Edit) => {
      const { on, ...rest } = edit;
      return send(on, { base, ...rest });
    },
    revert: (base: string, sha: string) => send(`revert/${encodeURIComponent(sha)}`, { base }),
  };
}
