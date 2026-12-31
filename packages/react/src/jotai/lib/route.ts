export interface Route {
  readonly store: string;
  readonly aria: string;
  readonly turn?: number;
}

export function routeFor(store: string, aria?: string, turn?: number): string {
  if (!store) return "#/";
  if (!aria) return "#/" + encodeURIComponent(store);
  return "#/" + encodeURIComponent(store) + "/" + encodeURIComponent(aria) + (turn !== undefined && turn > 0 ? ":" + turn : "");
}

export const ORDER_HASH = "#/order";

export const inOrder = (hash: string): boolean => /^#\/order([/?]|$)/.test(hash);

export function parseRoute(hash: string): Route | null {
  if (inOrder(hash)) return null;
  const q = hash.indexOf("?");
  const m = /^#\/([^/:]+)(?:\/([^/:]+)(?::(\d+))?)?$/.exec(q < 0 ? hash : hash.slice(0, q));
  if (!m) return null;
  try {
    const out = { store: decodeURIComponent(m[1] ?? ""), aria: m[2] ? decodeURIComponent(m[2]) : "" };
    return m[3] !== undefined ? { ...out, turn: Number(m[3]) } : out;
  } catch {
    return null;
  }
}
