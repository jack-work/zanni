export type Way = { readonly label: string; readonly href: string; readonly host: string };
export type Said = { readonly text: string } | Way;

const LINE = /^(?:([^\n:]{1,60}): )?(https:\/\/[^\s<>"]+)$/;
const WORD = /(https:\/\/[^\s<>"]*[^\s<>".,;:!?)'\]])/;

function wayOf(label: string, href: string): Way | undefined {
  try {
    const url = new URL(href);
    return url.protocol === "https:" && !url.username && !url.password ? { label, href: url.href, host: url.host } : undefined;
  } catch {
    return undefined;
  }
}

export function waysIn(text: string): Said[] {
  const out: Said[] = [];
  const add = (one: Said) => {
    const last = out[out.length - 1];
    if ("text" in one && last && "text" in last) out[out.length - 1] = { text: last.text + one.text };
    else if (!("text" in one) || one.text) out.push(one);
  };
  text.split("\n").forEach((line, i) => {
    if (i > 0) add({ text: "\n" });
    const [, label, href] = LINE.exec(line) ?? [];
    const whole = href && wayOf(label ?? "", href);
    if (whole) return add(whole);
    line.split(WORD).forEach((part, j) => add((j % 2 === 1 && wayOf("", part)) || { text: part }));
  });
  return out;
}
