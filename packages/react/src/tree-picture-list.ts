import type { TreeRowData } from "./tree-rows";
import type { Box, Places, Point } from "./tree-picture-layout";

export interface ListLine {
  readonly id: string;
  readonly depth: number;
  readonly title: string;
  readonly word: string;
  readonly tone: string;
  readonly note: string;
  readonly mark: string;
  readonly fold: "" | "Fold" | "Unfold";
  readonly held: boolean;
  readonly loose: boolean;
}

export interface CardRow {
  readonly row: TreeRowData;
  readonly id: string;
  readonly parent: string | undefined;
  readonly lines: readonly ListLine[];
}

export interface Held {
  readonly id: string;
  readonly at: Point;
  readonly stay?: Places;
}

export const listed = (kind: string | undefined): boolean => kind === "queue" || kind === "folder";

const isList = (row: TreeRowData): boolean => row.open && listed(row.item?.face?.kind);

function lineOf(row: TreeRowData, depth: number, held: boolean, loose: boolean): ListLine {
  const item = row.item;
  const waits = item?.face?.kind === "question" && item.state.tone === "waiting";
  return {
    id: row.id,
    depth,
    title: item?.title ?? row.label,
    word: item?.state.word ?? "",
    tone: item?.state.tone ?? "idle",
    note: waits ? item.state.word : (item?.who ?? ""),
    mark: item?.tags?.find((t) => t.tone === "bad")?.word ?? item?.fault ?? "",
    fold: row.expandable ? (row.open ? "Fold" : "Unfold") : "",
    held,
    loose,
  };
}

export function gatherLists(rows: readonly TreeRowData[], out: Places, held?: Held, pending?: string, mayList?: (id: string) => boolean): CardRow[] {
  const cards: CardRow[] = [];
  const lines = new Map<string, ListLine[]>();
  const listOf = new Map<string, { readonly list: string; readonly depth: number }>();
  for (const row of rows) {
    const up = row.parent === undefined ? undefined : listOf.get(row.parent);
    const taken = held?.id === row.id;
    if (up && (taken || !out[row.id])) {
      lines.get(up.list)?.push(lineOf(row, row.depth - up.depth, taken, pending === row.id));
      if (!taken) {
        listOf.set(row.id, up);
        continue;
      }
    }
    const own: ListLine[] = [];
    cards.push({ row, id: row.id, parent: up?.list ?? row.parent, lines: own });
    if (!isList(row) || mayList?.(row.id) === false) continue;
    lines.set(row.id, own);
    listOf.set(row.id, { list: row.id, depth: row.depth + 1 });
  }
  return cards;
}

export interface ListLook {
  readonly column: number;
  readonly line: number;
  readonly most: number;
  readonly zoom: number;
}

const HEAD = 110;
const FEWEST = 12;
const TALL = 0.7;

export function columnsFor(count: number, look: ListLook, room: number): number {
  const each = Math.max(FEWEST, Math.floor(((room * TALL) / look.zoom - HEAD) / look.line));
  return Math.max(1, Math.min(look.most, Math.ceil(count / each)));
}

type Make = (tag: string, text?: string, cls?: string) => HTMLElement;

export function drawList(el: Make, lines: readonly ListLine[], columns: number): HTMLElement {
  const list = el("ul", undefined, "zr-tp-list");
  list.style.setProperty("--columns", String(columns));
  list.style.setProperty("--rows", String(Math.ceil(lines.length / columns)));
  for (const line of lines) {
    const li = el("li", undefined, "zr-tp-line ordine-node");
    li.dataset.role = line.id;
    li.dataset.tone = line.tone;
    if (line.held) li.dataset.held = "";
    if (line.loose) li.dataset.loose = "";
    if (line.depth) li.style.setProperty("--depth", String(line.depth));
    const pick = el("button", undefined, "ordine-pick");
    pick.setAttribute("type", "button");
    pick.setAttribute("aria-pressed", "false");
    pick.title = line.title;
    pick.append(el("i", undefined, "ordine-dot"), el("span", line.word, "zr-tp-word"), el("span", line.title, "zr-tp-title"));
    if (line.mark) pick.append(el("span", line.mark, "zr-tp-mark"));
    if (line.note) pick.append(el("span", line.note, "zr-tp-note"));
    if (line.fold) {
      const fold = el("button", undefined, "ordine-fold");
      fold.setAttribute("type", "button");
      fold.setAttribute("aria-expanded", String(line.fold === "Fold"));
      fold.setAttribute("aria-label", line.fold + " " + line.title);
      fold.append(el("span", undefined, "z2-caret"));
      li.append(fold);
    }
    li.append(pick);
    list.append(li);
  }
  return list;
}

export function linesWithin(card: HTMLElement): readonly Box[] {
  return [...card.querySelectorAll<HTMLElement>(".zr-tp-line")].map((li) => {
    let x = li.offsetLeft;
    let y = li.offsetTop;
    for (let up = li.offsetParent as HTMLElement | null; up && up !== card; up = up.offsetParent as HTMLElement | null) {
      x += up.offsetLeft;
      y += up.offsetTop;
    }
    return { id: li.dataset.role as string, x, y, width: li.offsetWidth, height: li.offsetHeight };
  });
}
