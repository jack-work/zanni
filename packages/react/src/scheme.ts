import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { matches, useMedia } from "./lib/media";

export type Scheme = "light" | "dark";

const DARK = "(prefers-color-scheme: dark)";

function system(): Scheme {
  return matches(DARK) ? "dark" : "light";
}

function resolve(storage: string): Scheme {
  const kept = typeof localStorage === "undefined" ? null : localStorage.getItem(storage + ".scheme");
  return kept === "light" || kept === "dark" ? kept : system();
}

export function useScheme(storage: string, onScheme?: (scheme: Scheme) => void): readonly [Scheme, () => void] {
  const [scheme, setScheme] = useState<Scheme>(() => resolve(storage));
  const notify = useRef(onScheme);
  notify.current = onScheme;
  useLayoutEffect(() => {
    document.documentElement.dataset.scheme = scheme;
    notify.current?.(scheme);
  }, [scheme]);
  const systemDark = useMedia(DARK);
  useEffect(() => setScheme(resolve(storage)), [systemDark, storage]);
  const toggle = useCallback(() => {
    const next: Scheme = scheme === "dark" ? "light" : "dark";
    if (next === system()) localStorage.removeItem(storage + ".scheme");
    else localStorage.setItem(storage + ".scheme", next);
    setScheme(next);
  }, [scheme, storage]);
  return [scheme, toggle];
}
