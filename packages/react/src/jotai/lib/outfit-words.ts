export interface Sorted {
  readonly here: readonly string[];
  readonly gone: readonly string[];
}

export function sortOutfits(asked: readonly string[], names: readonly string[] | undefined): Sorted {
  if (!names) return { here: asked, gone: [] };
  return { here: asked.filter((n) => names.includes(n)), gone: asked.filter((n) => !names.includes(n)) };
}

export const goneWords = (gone: readonly string[]): string => "No outfit " + gone.join(", ") + " any more: left out.";

export const blamesOutfit = (why: string): boolean => /\boutfits?\b/i.test(why);

const PLAIN: readonly (readonly [RegExp, string, (name: string) => string])[] = [
  [/declared outfits only: "([^"]+)" is not one/, "outfit.unknown", (n) => "figaro has no outfit " + n + "."],
  [/outfit "([^"]+)" not found/, "outfit.unknown", (n) => "figaro has no outfit " + n + "."],
  [/outfit "([^"]+)" has no system\.provider/, "outfit.no_model", (n) => "the outfit " + n + " names no model. It needs a second one that does."],
  [/outfit (\S+) gives a new figaro/, "outfit.not_allowed", (n) => "the outfit " + n + " can not be worn by a chat made here."],
];

export function plainRefusal(why: string): string {
  for (const [seen, , words] of PLAIN) {
    const name = seen.exec(why)?.[1];
    if (name) return words(name);
  }
  return why;
}

export const refusalKind = (why: string): string => PLAIN.find(([seen]) => seen.test(why))?.[1] ?? (blamesOutfit(why) ? "outfit.other" : "other");

export const orderOutfits = (names: readonly string[], used: readonly string[]): readonly string[] => [...used.filter((n) => names.includes(n)), ...names.filter((n) => !used.includes(n))];

export function narrowOutfits(names: readonly string[], typed: string): readonly string[] {
  const parts = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return names.filter((n) => parts.every((p) => n.toLowerCase().includes(p)));
}
