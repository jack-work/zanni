import type { ReactNode } from "react";
import { duration } from "zanni-react";
import { leaseOf, safeHref, type Entry, type OrderRoute } from "./queue";

export interface RowContext {
  readonly now: number;
  readonly nameOf: (aria: string) => string;
  readonly open: (entry: string) => void;
}

export interface PageContext {
  readonly now: number;
  readonly nameOf: (aria: string) => string;
  readonly route: OrderRoute;
  readonly openIn: (node: string, entry: string) => void;
}

export function scoped(page: PageContext, node: string): RowContext {
  return {
    now: page.now,
    nameOf: page.nameOf,
    open: (entry) => page.openIn(node, entry),
  };
}

export const firstUnit = (ms: number): string => duration(ms).split(" ")[0] ?? "";

export function relative(at: number, now: number): string {
  const delta = now - at;
  if (Math.abs(delta) < 1000) return "now";
  return delta < 0 ? "in " + firstUnit(-delta) : firstUnit(delta) + " ago";
}

export function leaseText(
  entry: Entry,
  now: number,
): { text: string; tone: "live" | "lapsed" } | undefined {
  const lease = leaseOf(entry.claimedBy, now);
  if (lease.kind === "live") return { text: "lease " + firstUnit(lease.leftMs), tone: "live" };
  if (lease.kind === "lapsed") {
    return { text: "lease lapsed " + firstUnit(lease.overMs) + " ago", tone: "lapsed" };
  }
  return undefined;
}

export function Anchor({ href, children }: { href: string; children: ReactNode }) {
  const safe = safeHref(href);
  if (!safe) return <span className="ord-nolink">{children}</span>;
  return (
    <a className="ord-link" href={safe} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}
