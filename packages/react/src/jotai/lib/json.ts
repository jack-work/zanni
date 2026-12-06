export function text(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function instant(v: unknown): number | undefined {
  if (typeof v !== "string") return undefined;
  const t = Date.parse(v);
  return Number.isNaN(t) ? undefined : t;
}
