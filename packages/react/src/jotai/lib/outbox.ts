import type { AriaClient, Page } from "figaro-forms/aria";

export const RESEND_MS = 10 * 60_000;
export const ID_LIFE_MS = 23 * 3_600_000;
const CLOCK_SLACK_MS = 2 * 60_000;
const LOOK_PAGES = 20;
const PREFIX = "fw.outbox.";

export interface Kept {
  readonly id: string;
  readonly store: string;
  readonly aria: string;
  readonly text: string;
  readonly born: number;
  readonly pressed: number;
  readonly files: number;
}

export function messageId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function idOfKey(key: string | null): string | undefined {
  return key?.startsWith(PREFIX) ? key.slice(PREFIX.length) : undefined;
}

function keptAt(key: string): Kept | undefined {
  try {
    const k = JSON.parse(window.localStorage.getItem(key) ?? "") as Partial<Kept>;
    const whole = typeof k.id === "string" && typeof k.store === "string" && typeof k.aria === "string" && typeof k.text === "string" && typeof k.born === "number" && typeof k.pressed === "number";
    return whole ? ({ files: 0, ...k } as Kept) : undefined;
  } catch {
    return undefined;
  }
}

export function keptBefore(): Kept[] {
  try {
    const keys = Object.keys(window.localStorage).filter((key) => idOfKey(key) !== undefined);
    return keys.map(keptAt).filter((k) => k !== undefined).sort((a, b) => a.born - b.born);
  } catch {
    return [];
  }
}

export function keep({ id, store, aria, text, born, pressed, files }: Kept): void {
  try {
    window.localStorage.setItem(PREFIX + id, JSON.stringify({ id, store, aria, text, born, pressed, files }));
  } catch {
    return;
  }
}

export function forget(id: string): void {
  try {
    window.localStorage.removeItem(PREFIX + id);
  } catch {
    return;
  }
}

function says(page: Page, text: string, since: number): boolean {
  return page.parts.some((p) => {
    if (p.at !== undefined && p.at < since) return false;
    const inputs = (p.nodes ?? []).filter((n) => n.role === "input").map((n) => n.markdown ?? "");
    return [p.inquiry ?? "", ...(p.inquiry_segments ?? []).map((s) => s.text), ...inputs].some((t) => t.includes(text));
  });
}

export async function standsInChat(client: AriaClient, { aria, text, born }: Kept): Promise<boolean> {
  const since = born - CLOCK_SLACK_MS;
  let page = await client.read(aria, { backward: true });
  for (let i = 0; i < LOOK_PAGES; i++) {
    if (says(page, text.trim(), since)) return true;
    const first = page.parts[0];
    if (!first || !page.more.before || (first.at !== undefined && first.at < since)) return false;
    page = await client.read(aria, { at: page.prev ?? { turn: first.turn, node: first.from }, backward: true });
  }
  throw new Error("the chat is too long to look through");
}
