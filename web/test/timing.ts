import { appendFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";

export function recordTiming(name: string, value: number, limit: number, unit = "ms"): boolean {
  const over = value > limit;
  const [avg1, avg5] = loadavg();
  console.log(`timing ${name} ${value.toFixed(2)} ${unit} limit ${limit.toFixed(2)}${over ? " OVER" : ""} (report only)`);
  const path = process.env.ZANNI_TIMINGS;
  if (path) {
    const rec = { name, value, limit, unit, over, rev: process.env.ZANNI_REV ?? "unknown", load: { avg1, avg5, cpus: cpus().length } };
    appendFileSync(path, JSON.stringify(rec) + "\n");
  }
  return over;
}
