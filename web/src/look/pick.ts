import band from "../../../assets/v2/z2-theme-band.css?url";
import figaro from "../../../assets/v2/z2-theme-figaro.css?url";
import registro from "../../../assets/v2/z2-theme-registro.css?url";
import tree from "../../../assets/v2/z2-theme-tree.css?url";

export const themeSheets = { band, figaro, registro, tree } as const;
export const OWN_THEME = "registro";
const SHEET = "fw-theme";
const KEY = "fw.look";
const schemes = new Set(["light", "dark"]);

export type Theme = keyof typeof themeSheets;
export type Scheme = "dark" | "light" | "device";

export interface Look {
  readonly theme?: Theme;
  readonly scheme?: string;
}

export interface Kept {
  readonly theme: Theme;
  readonly scheme: Scheme;
}

function isTheme(name: unknown): name is Theme {
  return typeof name === "string" && Object.hasOwn(themeSheets, name);
}

export function lookFromQuery(search: string, worn: string | undefined): Look {
  const q = new URLSearchParams(search);
  const theme = q.get("theme") ?? "";
  const scheme = q.get("scheme") ?? "";
  return {
    ...(isTheme(theme) && theme !== worn ? { theme } : {}),
    ...(schemes.has(scheme) ? { scheme } : {}),
  };
}

function parsed(raw: string | null): { theme?: unknown; scheme?: unknown } {
  try {
    return Object(JSON.parse(raw ?? "null")) as object;
  } catch {
    return {};
  }
}

export function readKept(raw: string | null): Kept {
  const { theme, scheme } = parsed(raw);
  return {
    theme: isTheme(theme) ? theme : OWN_THEME,
    scheme: scheme === "light" || scheme === "device" ? scheme : "dark",
  };
}

export function kept(): Kept {
  try {
    return readKept(localStorage.getItem(KEY));
  } catch {
    return readKept(null);
  }
}

export function wearTheme(theme: Theme, doc: Document = document): void {
  const root = doc.documentElement;
  const old = [...doc.querySelectorAll("link." + SHEET)];
  const done = () => {
    old.forEach((n) => n.remove());
    root.dataset.theme = theme;
  };
  if (theme === OWN_THEME) return done();
  const link = doc.createElement("link");
  link.rel = "stylesheet";
  link.className = SHEET;
  link.href = themeSheets[theme];
  link.addEventListener("load", done, { once: true });
  link.addEventListener("error", () => link.remove(), { once: true });
  doc.head.append(link);
}

export function wearLook({ theme, scheme }: Look, doc: Document = document): void {
  const root = doc.documentElement;
  if (theme && theme !== root.dataset.theme) wearTheme(theme, doc);
  if (scheme) root.dataset.scheme = scheme;
}

export function keepLook(look: Kept): void {
  wearLook(look);
  try {
    localStorage.setItem(KEY, JSON.stringify(look));
  } catch {
    return;
  }
}

export function wearLookFromQuery(doc: Document = document): Look {
  const look = lookFromQuery(doc.location.search, doc.documentElement.dataset.theme);
  wearLook(look, doc);
  return look;
}
