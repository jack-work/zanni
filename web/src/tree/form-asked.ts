import { onDevHost } from "./hosts";

const REF = /^(mock|@[a-z0-9-]{1,64})$/;

type Where = Pick<Location, "search" | "protocol" | "hostname">;

export function treeFormAsked(loc: Where = location): string | null {
  const v = new URLSearchParams(loc.search).get("form");
  if (v == null || !REF.test(v)) return null;
  return onDevHost(loc) ? v : null;
}
