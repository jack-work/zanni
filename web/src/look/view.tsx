import { atom, useAtom, useAtomValue } from "jotai";
import { PitList, PitRow } from "zanni-react";
import { keepLook, kept, themeSheets, type Kept, type Scheme, type Theme } from "./pick";

const base = atom<Kept>(kept());
const lookAtom = atom(
  (get) => get(base),
  (get, set, change: Partial<Kept>) => {
    const next = { ...get(base), ...change };
    set(base, next);
    keepLook(next);
  },
);

const THEMES: Readonly<Record<Theme, string>> = {
  registro: "Registro",
  figaro: "Figaro",
  band: "Band",
  tree: "Tree",
};

const SCHEMES: Readonly<Record<Scheme, string>> = {
  dark: "Dark",
  light: "Light",
  device: "As the device",
};

const themes = (Object.keys(THEMES) as Theme[]).filter((t) => t in themeSheets);
const schemes = Object.keys(SCHEMES) as Scheme[];

export function LookSays() {
  const { theme, scheme } = useAtomValue(lookAtom);
  return <>{THEMES[theme] + ", " + SCHEMES[scheme].toLowerCase()}</>;
}

export function LookView() {
  const [look, change] = useAtom(lookAtom);
  return (
    <>
      <PitList label="Theme">
        {themes.map((theme) => (
          <PitRow
            key={theme}
            id={theme}
            action="theme"
            label={THEMES[theme]}
            current={look.theme === theme}
            onClick={() => change({ theme })}
          />
        ))}
      </PitList>
      <PitList label="Light or dark">
        {schemes.map((scheme) => (
          <PitRow
            key={scheme}
            id={scheme}
            action="scheme"
            label={SCHEMES[scheme]}
            current={look.scheme === scheme}
            onClick={() => change({ scheme })}
          />
        ))}
      </PitList>
    </>
  );
}
