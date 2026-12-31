const USUAL = "en-US";

function split(tag: string): { tongue: string; region: string } {
  try {
    const at = new Intl.Locale(tag);
    const region = /^[A-Z]{2}$/.test(at.region ?? "") ? at.region! : "";
    return { tongue: /^[a-z]{2,3}$/.test(at.language) ? at.language : "", region };
  } catch {
    return { tongue: "", region: "" };
  }
}

export function spokenLanguage(first: string, all: readonly string[] = []): string {
  const { tongue, region } = split(first);
  if (!tongue) return USUAL;
  const own = region || all.map(split).find((l) => l.tongue === tongue && l.region)?.region;
  const usual = own || split(new Intl.Locale(tongue).maximize().toString()).region;
  return usual ? tongue + "-" + usual : USUAL;
}

export const languageHere = (): string => spokenLanguage(navigator.language, navigator.languages);
