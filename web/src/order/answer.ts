import type { TreeAction, TreeInput, TreeOutcome } from "zanni-react";

export interface Question {
  readonly issue: string;
  readonly title: string;
  readonly options: readonly string[];
}

export type Answer = (question: Question, input: TreeInput) => Promise<TreeOutcome>;

const WORDS_MAX = 4000;
const PATIENCE_MS = 20_000;

const UNSURE =
  "No reply came, so nobody knows yet whether your answer is written. " +
  "If the question stays open, send it again: it is never written twice.";
const AWAY =
  "The machine that writes answers can not be reached now. " +
  "If the question stays open, send it again.";
const SIGNED_OUT = "You are signed out. Sign in again, then answer.";

export const answerAction = (q: Question): TreeAction => ({
  name: "answer",
  title: "Your answer",
  go: "Answer",
  limit: WORDS_MAX,
  ...(q.options.length > 0 && { choices: q.options }),
});

interface Words {
  readonly unsure: string;
  readonly away: string;
  readonly signedOut: string;
}

export async function post(url: string, body: object, words: Words): Promise<TreeOutcome> {
  try {
    const reply = await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      redirect: "manual",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
      signal: AbortSignal.timeout(PATIENCE_MS),
    });
    if (reply.status === 401 || reply.type === "opaqueredirect") {
      return { ok: false, said: words.signedOut };
    }
    const { said } = (await reply.json().catch(() => ({}))) as { said?: unknown };
    if (typeof said !== "string" || !said) {
      return { ok: false, unsure: true, said: reply.status >= 500 ? words.away : words.unsure };
    }
    return { ok: reply.status === 200, unsure: reply.status >= 500, said };
  } catch {
    return { ok: false, unsure: true, said: words.unsure };
  }
}

const WORDS: Words = { unsure: UNSURE, away: AWAY, signedOut: SIGNED_OUT };

export const answerAt =
  (url: string): Answer =>
  ({ issue, title }, { choice, text }) =>
    post(url, { issue, title, option: choice, text }, WORDS);
