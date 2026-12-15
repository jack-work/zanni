const DEV_HOSTS = /^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.kelliher\.dev)$/;
const REF = /^(mock|@[a-z0-9-]{1,64})$/;

type Where = Pick<Location, "search" | "protocol" | "hostname">;

export function treeFormAsked(loc: Where = location, dev: RegExp = DEV_HOSTS): string | null {
  const v = new URLSearchParams(loc.search).get("form");
  if (v == null || !REF.test(v)) return null;
  return loc.protocol === "file:" || dev.test(loc.hostname) ? v : null;
}
