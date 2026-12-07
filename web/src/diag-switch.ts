import { useEffect, useState } from "react";

const KEY = "fw.diag";
const TAPS = 5;
const WINDOW_MS = 2000;

export function diagFromUrl(search: string, stored: string | null): boolean {
  const q = new URLSearchParams(search);
  if (!q.has("diag")) return stored === "1";
  const v = q.get("diag");
  return v !== "0" && v !== "off";
}

function remember(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    return;
  }
}

function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function useDiagSwitch(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => diagFromUrl(location.search, stored()));
  const set = (next: boolean) => {
    remember(next);
    setOn(next);
  };
  useEffect(() => remember(on), []);
  useEffect(() => {
    let taps: number[] = [];
    const tap = (ev: PointerEvent) => {
      if (!(ev.target instanceof Element) || !ev.target.closest(".fw-status")) return;
      const now = ev.timeStamp;
      taps = [...taps.filter((t) => now - t < WINDOW_MS), now];
      if (taps.length < TAPS) return;
      taps = [];
      setOn((was) => {
        remember(!was);
        return !was;
      });
    };
    document.addEventListener("pointerup", tap);
    return () => document.removeEventListener("pointerup", tap);
  }, []);
  return [on, set];
}
