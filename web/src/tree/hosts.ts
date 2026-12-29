export const DEV_HOSTS = /^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.kelliher\.dev)$/;

export const onDevHost = (loc: Pick<Location, "protocol" | "hostname">): boolean =>
  loc.protocol === "file:" || DEV_HOSTS.test(loc.hostname);
