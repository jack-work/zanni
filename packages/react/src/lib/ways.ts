export type Way = { readonly label: string; readonly href: string; readonly host: string };
export type Said = { readonly text: string } | Way;

const LINE = /^(?:([^\n:]{1,60}): )?(https:\/\/[^\s<>"]+)$/i;
const WORD = /(https:\/\/[^\s<>"]+)/i;
const OPENS: Readonly<Record<string, string>> = { ")": "(", "]": "[" };

const count = (text: string, sign: string): number => text.split(sign).length - 1;

function withoutStop(address: string): string {
  const last = address.slice(-1);
  const opens = OPENS[last];
  const closesItsOwn = opens !== undefined && count(address, opens) >= count(address, last);
  return /[.,;:!?)'\]]/.test(last) && !closesItsOwn ? withoutStop(address.slice(0, -1)) : address;
}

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
    const addWay = (label: string, said: string, before: string) => {
      const address = withoutStop(said);
      const way = wayOf(label, address);
      add(way ?? { text: before + address });
      add({ text: said.slice(address.length) });
    };
    const [, label, href] = LINE.exec(line) ?? [];
    if (href) return addWay(label ?? "", href, label ? label + ": " : "");
    line.split(WORD).forEach((part, j) => (j % 2 === 1 ? addWay("", part, "") : add({ text: part })));
  });
  return out;
}
