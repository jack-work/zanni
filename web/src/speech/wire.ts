import type { Opened } from "./live-words";

export const ROUTES = {
  limits: "audio/speech/limits",
  voices: "audio/speech/voices",
  tts: "audio/speech/tts",
  clip: "audio/speech/clip/",
  stream: "stt/speech/stream",
  file: "stt/speech/file",
} as const;

export const SESSION_MS = 5 * 60000;
export const FILE_BYTES = 10 * 1024 * 1024;

export interface Limits {
  readonly tts?: {
    readonly part_chars?: number;
    readonly day_chars?: number;
    readonly day_used?: number;
  };
  readonly stt?: {
    readonly session_ms?: number;
    readonly day_ms?: number;
    readonly day_used_ms?: number;
  };
  readonly file?: { readonly bytes?: number };
}

export type Service =
  | { readonly state: "asking" }
  | { readonly state: "absent" }
  | {
    readonly state: "ready";
    readonly limits: Limits;
    readonly voice: string;
    readonly voices: readonly string[];
  };

export interface Refusal {
  readonly error?: string;
  readonly limit?: number;
  readonly used?: number;
}

export type Side = "speak" | "listen";

export function spokenLanguage(language: string): string {
  return /^[a-z]{2,3}(-[A-Z]{2})?$/.test(language) ? language : "en-US";
}

export function refusalText(side: Side, refusal: Refusal): string {
  const { error = "", limit = 0, used = 0 } = refusal;
  if (error === "day-limit") {
    const amount = side === "speak"
      ? `${used.toLocaleString("en-US")} of ${limit.toLocaleString("en-US")} characters`
      : `${Math.round(used / 60000)} of ${Math.round(limit / 60000)} minutes`;
    return `Today's limit is reached${limit ? `: ${amount} used` : ""}. It starts again tomorrow.`;
  }
  if (/busy/.test(error)) return "Speech is busy. Try again in a moment.";
  if (/too long/.test(error)) return "This part is too long to be read.";
  if (/too large|too big/.test(error)) return "This recording is too large.";
  return side === "speak"
    ? "The voice failed. Play goes on from this part."
    : "The words could not be made out. Try again.";
}

export class Wire {
  constructor(private readonly stamp: (url: URL) => URL) {}

  words(language: string): URL {
    return this.socket(ROUTES.stream, { lang: spokenLanguage(language) });
  }

  voice(voice: string): URL {
    return this.socket(ROUTES.tts, { voice, format: "pcm" });
  }

  clip(audioId: string): string {
    return this.address(ROUTES.clip + encodeURIComponent(audioId)).href;
  }

  async service(): Promise<Service> {
    try {
      const [limits, voices] = await Promise.all([
        this.json<Limits>(ROUTES.limits),
        this.json<{ default?: string; voices?: string[] }>(ROUTES.voices),
      ]);
      if (!limits || !voices) return { state: "absent" };
      const voice = voices.default ?? voices.voices?.[0] ?? "";
      const all = new Set([voice, ...(voices.voices ?? [])].filter(Boolean));
      return { state: "ready", limits, voice, voices: [...all] };
    } catch {
      return { state: "absent" };
    }
  }

  async send(file: Blob, type: string, signal: AbortSignal): Promise<Opened> {
    const headers = { "Content-Type": type };
    const order = { method: "POST", headers, body: file, signal };
    const answer = await fetch(this.address(ROUTES.file), order);
    const body = (await answer.json().catch(() => ({}))) as Refusal & { text?: string };
    const refusal = answer.status === 413 ? { error: "too large" } : body;
    if (!answer.ok) throw new Error(refusalText("listen", refusal));
    return { text: body.text ?? "" };
  }

  private address(route: string, params: Record<string, string> = {}): URL {
    const url = this.stamp(new URL(route, document.baseURI));
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    return url;
  }

  private socket(route: string, params: Record<string, string>): URL {
    const url = this.address(route, params);
    url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
    return url;
  }

  private async json<T>(route: string): Promise<T | null> {
    const answer = await fetch(this.address(route), { headers: { Accept: "application/json" } });
    if (!answer.ok || !answer.headers.get("Content-Type")?.includes("json")) return null;
    return (await answer.json()) as T;
  }
}
