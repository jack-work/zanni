import { ORDER_HASH, routeFor, takePlace } from "zanni-react/jotai";
import { askedHash, recordHash } from "./comedia/route";
import { RECORD, keepHomes } from "./order/homes";

const TAP = "tap";
const WORDS = new Set([TAP, "open", "word", "aria"]);
const ASKED = /^([0-9a-f]{12})(?:@([0-9a-f]{32}))?$/;
const FIGARO = /^[0-9a-f]{32}$/;

export interface Tap {
  readonly hash: string;
  readonly wins: boolean;
  readonly homes: readonly (readonly [string, string])[];
}

export function tapIn(search: string, store: string): Tap | undefined {
  const said = new URLSearchParams(search);
  if (!said.has(TAP)) return undefined;
  const asked = (said.get("open") ?? "").split(",").flatMap((one) => {
    const [, id, form] = ASKED.exec(one) ?? [];
    return id ? [{ id, form }] : [];
  });
  const homes = asked.flatMap(({ id, form }) => (form ? [[id, "@" + form] as const] : []));
  const ids = [...new Set(asked.map((a) => a.id))];
  const [first] = ids;
  const word = said.get("word") ?? "";
  const aria = said.get("aria") ?? "";
  const wins = !first && FIGARO.test(aria);
  if (wins) return { hash: routeFor(store, aria), wins, homes };
  if (!first) return { hash: "", wins, homes };
  const told = RECORD.test(word) ? word : undefined;
  const hash = ids.length > 1 ? askedHash(ids, ORDER_HASH) : recordHash(first, told, ORDER_HASH);
  return { hash, wins, homes };
}

const bare = (hash: string): boolean => hash.length < 2;

const LEFT = "fig-tap";
const AGAIN = "fw.tap.again";

function leftAtSignIn(): string {
  const kept = document.cookie.split("; ").find((one) => one.startsWith(LEFT + "="));
  const search = kept ? "?" + kept.slice(LEFT.length + 1) : "";
  return new URLSearchParams(search).has(TAP) ? search : "";
}

function dropLeft(): void {
  const { pathname } = new URL("./", document.baseURI);
  document.cookie = LEFT + "=; Path=" + pathname + "; Max-Age=0; SameSite=Lax";
}

function goesAgain(search: string): boolean {
  try {
    if (sessionStorage.getItem(AGAIN) === search) return false;
    sessionStorage.setItem(AGAIN, search);
    return true;
  } catch {
    return false;
  }
}

function withTap(left: string, store: string): string {
  const rest = searchWithoutTap(location.search);
  const search = rest ? rest + "&" + left.slice(1) : left;
  return location.pathname + search + (tapIn(left, store)?.hash || location.hash);
}

export function fetchLeftTap(store: string, live: boolean, clearTheWay: () => void): void {
  const left = document.visibilityState === "visible" ? leftAtSignIn() : "";
  if (!left) return;
  if (!live) {
    if (goesAgain(left)) location.assign(withTap(left, store));
    return;
  }
  dropLeft();
  if (openHere(location.pathname + left, store)) clearTheWay();
}

export function takeTap(store: string): void {
  const left = leftAtSignIn();
  if (left) {
    dropLeft();
    if (!new URLSearchParams(location.search).has(TAP)) {
      history.replaceState(history.state, "", withTap(left, store));
    }
  }
  const place = takePlace();
  const tap = tapIn(location.search, store);
  if (!tap) {
    if (place && bare(location.hash)) history.replaceState(history.state, "", place);
    return;
  }
  keepHomes(tap.homes);
  if (tap.hash && (tap.wins || bare(location.hash))) {
    history.replaceState(history.state, "", location.pathname + location.search + tap.hash);
  }
}

export function searchWithoutTap(search: string): string {
  if (!new URLSearchParams(search).has(TAP)) return search;
  const rest = search
    .slice(1)
    .split("&")
    .filter((one) => !WORDS.has(one.split("=")[0] ?? ""));
  return rest.length > 0 ? "?" + rest.join("&") : "";
}

export const addressWithoutTap = (): string =>
  location.origin + location.pathname + searchWithoutTap(location.search);

export function endTap(): void {
  const rest = searchWithoutTap(location.search);
  if (rest === location.search) return;
  history.replaceState(history.state, "", location.pathname + rest + location.hash);
}

export function openHere(to: string, store: string): boolean {
  const at = new URL(to, location.href);
  if (at.origin !== location.origin || at.pathname !== location.pathname) return false;
  const tap = tapIn(at.search, store);
  if (tap) keepHomes(tap.homes);
  const hash = tap?.wins || bare(at.hash) ? (tap?.hash ?? "") : at.hash;
  if (!hash) return false;
  location.hash = hash;
  return true;
}

export function heedTaps(store: string, signedOut: () => boolean, clearTheWay: () => void): void {
  navigator.serviceWorker?.addEventListener("message", (e: MessageEvent) => {
    const to = (e.data as { open?: unknown } | null)?.open;
    if (typeof to !== "string" || signedOut()) return;
    if (!openHere(to, store)) return;
    clearTheWay();
    e.ports[0]?.postMessage("open");
  });
}
