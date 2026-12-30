export interface Kind {
  readonly id: string;
  readonly title: string;
  readonly say?: string;
  readonly on: boolean;
  readonly stands_out?: boolean;
}

export interface Night {
  readonly on: boolean;
  readonly from: string;
  readonly to: string;
  readonly zone: string;
}

export interface Device {
  readonly id: string;
  readonly name: string;
  readonly site?: string;
  readonly on: boolean;
}

export interface Notify {
  readonly key: string;
  readonly kinds: readonly Kind[];
  readonly night: Night;
  readonly devices: readonly Device[];
}

export interface Choices {
  readonly kinds?: Readonly<Record<string, boolean>>;
  readonly night?: Night;
}

const NO_ANSWER = "No answer from the server. Try again in a moment.";
const NOT_HERE = "This site can not send notifications yet.";
const NOT_YOU = "You are signed out, or this is not your account. Sign in again.";

const RING_PATIENCE_MS = 20_000;

function wordsFor(status: number, said: unknown): string {
  const own = (said as { error?: unknown } | null)?.error;
  if (typeof own === "string" && own) return own;
  if (status === 404) return NOT_HERE;
  if (status === 401 || status === 403 || status === 0) return NOT_YOU;
  return NO_ANSWER;
}

function isState(v: unknown): v is Notify {
  const s = v as Partial<Notify> | null;
  return (
    typeof s?.key === "string" &&
    Array.isArray(s.kinds) &&
    Array.isArray(s.devices) &&
    typeof s.night === "object" &&
    s.night !== null
  );
}

export function notifyCalls(base: string) {
  const root = new URL(base, document.baseURI);
  async function ask(path: string, method = "GET", body?: object): Promise<unknown> {
    let reply: Response;
    try {
      reply = await window.fetch(new URL(path, root), {
        method,
        credentials: "same-origin",
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(RING_PATIENCE_MS),
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        ...(body && { body: JSON.stringify(body) }),
      });
    } catch {
      throw new Error(NO_ANSWER);
    }
    const said: unknown = await reply.json().catch(() => null);
    if (!reply.ok) throw new Error(wordsFor(reply.status, said));
    return said;
  }
  async function state(path: string, method?: string, body?: object): Promise<Notify> {
    const said = await ask(path, method, body);
    if (!isState(said)) throw new Error(NO_ANSWER);
    return said;
  }
  const device = (id: string) => "devices/" + encodeURIComponent(id);
  return {
    read: () => state(""),
    add: (subscription: PushSubscriptionJSON, name: string) =>
      state("devices", "POST", { subscription, name }),
    turn: (id: string, on: boolean) => state(device(id), "POST", { on }),
    remove: (id: string) => state(device(id), "DELETE"),
    choose: (choices: Choices) => state("choices", "POST", choices),
    ring: (id: string) => ask("ring", "POST", { device: id }).then(() => undefined),
  };
}

export type NotifyCalls = ReturnType<typeof notifyCalls>;
