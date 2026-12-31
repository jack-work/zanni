import { time } from "../../index";

export interface Dated {
  readonly id: string;
  readonly state: string;
  readonly activeAt: number | undefined;
}

export type Day = "Today" | "Yesterday" | "Earlier";

export interface DayGroup<T> {
  readonly day: Day;
  readonly rows: readonly T[];
}

const DAYS: readonly Day[] = ["Today", "Yesterday", "Earlier"];
const WEEK_DAYS = 6;

function midnight(now: number, daysBack: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysBack).getTime();
}

export function dayOf(row: Dated, now: number): Day {
  const at = row.activeAt ?? 0;
  if (row.state === "active" || at >= midnight(now, 0)) return "Today";
  return at >= midnight(now, 1) ? "Yesterday" : "Earlier";
}

export function byDay<T extends Dated>(rows: readonly T[], now: number): DayGroup<T>[] {
  return DAYS.map((day) => ({ day, rows: rows.filter((r) => dayOf(r, now) === day) })).filter((g) => g.rows.length > 0);
}

export function whenOf(row: Dated, now: number): string {
  if (row.state === "active") return "now";
  const at = row.activeAt;
  if (!at) return "";
  const day = dayOf(row, now);
  if (day !== "Earlier") return time(at);
  const near = at >= midnight(now, WEEK_DAYS);
  return new Date(at).toLocaleDateString([], near ? { weekday: "short" } : { month: "short", day: "numeric" });
}

export function holdDays<T extends Dated>(last: readonly DayGroup<T>[], rows: readonly T[], now: number, own: readonly T[] = []): DayGroup<T>[] {
  if (last.length === 0) return byDay(rows, now);
  const fresh = new Map(rows.map((r) => [r.id, r]));
  const held = last.map((g) => ({ day: g.day, rows: g.rows.map((r) => fresh.get(r.id) ?? r) }));
  const there = new Set(last.flatMap((g) => g.rows.map((r) => r.id)));
  const joins = own.filter((r) => !there.has(r.id)).map((r) => fresh.get(r.id) ?? r);
  if (joins.length === 0) return held;
  const today = held.find((g) => g.day === "Today")?.rows ?? [];
  return [{ day: "Today", rows: [...joins, ...today] }, ...held.filter((g) => g.day !== "Today")];
}
