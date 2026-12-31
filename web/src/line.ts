import type { AriaClient } from "figaro-forms/aria";

const DIAL_MS = 10_000;
const YOUNG_MS = 3000;
const dialling = new Map<WebSocket, number>();

export class PatientSocket extends WebSocket {
  constructor(url: string | URL, protocols?: unknown) {
    super(url, protocols as string[] | undefined);
    const enough = setTimeout(() => this.close(), DIAL_MS);
    dialling.set(this, performance.now());
    const over = () => {
      clearTimeout(enough);
      dialling.delete(this);
    };
    this.addEventListener("open", over);
    this.addEventListener("close", over);
  }
}

export function hurryWhenBack({ connection }: Pick<AriaClient, "connection">): () => void {
  let again: ReturnType<typeof setTimeout> | undefined;
  const back = () => {
    clearTimeout(again);
    if (document.visibilityState !== "visible") return;
    if (["open", "signedout", "closed"].includes(connection.state)) return;
    const young = YOUNG_MS - (performance.now() - Math.max(-Infinity, ...dialling.values()));
    if (young > 0) {
      again = setTimeout(back, young);
      return;
    }
    (connection as unknown as { retry: number }).retry = 0;
    connection.reconnectNow();
    for (const hung of [...dialling.keys()]) hung.close();
  };
  document.addEventListener("visibilitychange", back);
  window.addEventListener("online", back);
  return () => {
    clearTimeout(again);
    document.removeEventListener("visibilitychange", back);
    window.removeEventListener("online", back);
  };
}
