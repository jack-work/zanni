export const PART_CHARS = { first: 500, rest: 2000 } as const;

const TITLES = "Mr|Mrs|Ms|Dr|Prof|St|Sr|Jr|No|Fig|Vol";
const SHORT = "vs|e\\.g|i\\.e|cf|pp?|ca|approx|bzw|z\\.\\s?B";
const ABBREVIATION = new RegExp(
  `(?:^|[\\s("'\u201c\u2018])(?:${TITLES}|${SHORT}|\\p{Lu})\\.\\s*$`, "u",
);

function paragraphs(text: string): string[] {
  return text.match(/[\s\S]+?(?:\n[^\S\n]*\n\s*|$)/g) ?? [];
}

function sentences(paragraph: string): string[] {
  const out: string[] = [];
  let open = "";
  const unwrapped = paragraph.replace(/\n/g, " ");
  const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
  for (const { segment, index } of segmenter.segment(unwrapped)) {
    open += paragraph.slice(index, index + segment.length);
    if (ABBREVIATION.test(open.slice(-24))) continue;
    out.push(open);
    open = "";
  }
  if (open) out.push(open);
  return out;
}

function pieces(sentence: string, most: number): string[] {
  const out: string[] = [];
  let rest = sentence;
  while (rest.trimEnd().length > most) {
    const space = rest.slice(0, most).search(/\s+\S*$/);
    let at = space > most / 2 ? space + 1 : most;
    if (/[\ud800-\udbff]/.test(rest[at - 1]!)) at--;
    out.push(rest.slice(0, at));
    rest = rest.slice(at);
  }
  out.push(rest);
  return out;
}

export interface PartSizes {
  readonly first: number;
  readonly rest: number;
}

export function cutText(text: string, sizes: PartSizes = PART_CHARS): string[] {
  const parts: string[] = [];
  let part = "";
  const room = () => (parts.length ? sizes.rest : sizes.first);
  const close = () => {
    if (!part.trim()) return;
    parts.push(part);
    part = "";
  };
  for (const paragraph of paragraphs(text.replace(/\r\n?/g, "\n"))) {
    if (part.length >= room() / 2 && part.length + paragraph.trimEnd().length > room()) close();
    for (const piece of sentences(paragraph).flatMap((s) => pieces(s, sizes.rest))) {
      if (part.length + piece.trimEnd().length > room()) close();
      part += piece;
    }
  }
  if (part.trim() || !parts.length) close();
  else parts[parts.length - 1] += part;
  return parts;
}
