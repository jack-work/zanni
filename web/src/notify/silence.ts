import { notifyCalls } from "./calls";
import { forget, subscribed } from "./phone";
import { baseHere } from "./says";

const PATIENCE_MS = 4000;

export async function ringsHere(): Promise<boolean> {
  return (await subscribed()) !== undefined;
}

export async function silenceHere(): Promise<boolean> {
  const own = await subscribed().catch(() => undefined);
  if (own === undefined) return true;
  const removed = notifyCalls(baseHere()).remove(own);
  const late = new Promise<never>((_, broke) => setTimeout(broke, PATIENCE_MS));
  const [offered, forgotten] = await Promise.allSettled([
    Promise.race([removed, late]),
    Promise.race([forget(), late]),
  ]);
  return offered.status === "fulfilled" || forgotten.status === "fulfilled";
}
