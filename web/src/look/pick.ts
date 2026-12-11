import band from "../../../assets/v2/z2-theme-band.css?url";
import figaro from "../../../assets/v2/z2-theme-figaro.css?url";
import registro from "../../../assets/v2/z2-theme-registro.css?url";
import tree from "../../../assets/v2/z2-theme-tree.css?url";

export const themeSheets = { band, figaro, registro, tree } as const;
const schemes = new Set(["light", "dark"]);

type Theme = keyof typeof themeSheets;

export interface Look {
  readonly theme?: Theme;
  readonly scheme?: string;
}

function isTheme(name: string): name is Theme {
  return Object.hasOwn(themeSheets, name);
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

export function wearLookFromQuery(doc: Document = document): Look {
  const root = doc.documentElement;
  const look = lookFromQuery(doc.location.search, root.dataset.theme);
  if (look.theme) {
    const link = doc.createElement("link");
    link.rel = "stylesheet";
    link.href = themeSheets[look.theme];
    doc.head.append(link);
    root.dataset.theme = look.theme;
  }
  if (look.scheme) root.dataset.scheme = look.scheme;
  return look;
}
