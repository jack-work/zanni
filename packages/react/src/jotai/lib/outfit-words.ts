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

const PLAIN: readonly (readonly [RegExp, (name: string) => string])[] = [
  [/declared outfits only: "([^"]+)" is not one/, (n) => "figaro has no outfit " + n + "."],
  [/outfit "([^"]+)" not found/, (n) => "figaro has no outfit " + n + "."],
  [/outfit "([^"]+)" has no system\.provider/, (n) => "the outfit " + n + " names no model. It needs a second one that does."],
  [/outfit (\S+) gives a new figaro/, (n) => "the outfit " + n + " can not be worn by a chat made here."],
];

export function plainRefusal(why: string): string {
  for (const [seen, words] of PLAIN) {
    const name = seen.exec(why)?.[1];
    if (name) return words(name);
  }
  return why;
}
