const DEV_HOSTS = /^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.kelliher\.dev)$/;
const REF = /^(mock|@[a-z0-9-]{1,64})$/;

export function treeFormAsked(loc: Location = location): string | null {
  const v = new URLSearchParams(loc.search).get("form");
  if (v == null || !REF.test(v)) return null;
  return loc.protocol === "file:" || DEV_HOSTS.test(loc.hostname) ? v : null;
}
