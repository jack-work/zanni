import { useEffect, useMemo, useRef, useState } from "react";
import { treeRows, useMedia, type TreeDrawing, type TreeItem, type TreeRowData } from "zanni-react";
import alberoRaw from "../../../assets/albero/albero.js";
import stratiRaw from "../../../assets/strati/strati.js";
import { layTree, type Card, type Laid, type Line } from "./tree-layout";

interface Sheet {
  readonly viewport: HTMLElement;
  readonly controls: readonly HTMLElement[];
  graph(): Laid | null;
  show(graph: object): void;
  card(spec: object, box: Card): HTMLElement;
  drawCards(before: ReadonlyMap<string, Card> | null, draw: { node(box: Card): HTMLElement }): void;
  drawLines(selected: string | undefined, merge: unknown): void;
  scheduleFit(): void;
  detach(): void;
}

const albero = alberoRaw as { mount(doc: Document, options: object): Sheet };
const strati = stratiRaw as {
  mergeSegments(edges: readonly Line[]): readonly object[];
  junctions(segments: readonly object[]): readonly object[];
};

const CARD = { width: 236, height: 104, indent: 32, gap: 24, aside: 40 };
const WIDE = { ...CARD, sideBySide: true, readable: 0.7 };
const NARROW = { ...CARD, width: 290, sideBySide: false, readable: 0.95 };
const CARDS_AT_FIRST = 24;

const pictured = (row: TreeRowData): TreeItem => row.item as TreeItem;

function cardOf(
  sheet: Sheet,
  row: TreeRowData,
  box: Card,
  drawing: TreeDrawing,
  fold: (row: TreeRowData) => void,
): HTMLElement {
  const item = pictured(row);
  const pressing = item.tags?.find((t) => t.tone === "bad")?.word ?? item.fault;
  const card = sheet.card(
    {
      id: item.id,
      title: item.title,
      mark: "tone",
      line: [item.state.word, item.who].filter(Boolean).join("  "),
      flag: pressing ? { text: pressing, tone: "bad" } : null,
      picked: item.id === drawing.selected,
      onPick: () => {
        if (!drawing.activate(item.id) && row.expandable) fold(row);
      },
      footer: row.expandable
        ? {
            text: row.open ? "Fold" : "Unfold",
            label: (row.open ? "Fold " : "Unfold ") + item.title,
            expanded: row.open,
            onToggle: () => fold(row),
          }
        : null,
    },
    box,
  );
  card.dataset.tone = item.state.tone;
  const news = drawing.fresh.get(item.id)?.kind;
  if (news) card.dataset.fresh = news;
  return card;
}

export default function TreePicture({ drawing, label }: { drawing: TreeDrawing; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const [sheet, setSheet] = useState<Sheet>();
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(new Map());
  const narrow = useMedia("(max-width: 900px)");
  const look = narrow ? NARROW : WIDE;
  const { roots, levelsWithin } = drawing;
  const [levels] = useState(() => levelsWithin(CARDS_AT_FIRST));
  const rows = useMemo(
    () => treeRows(roots, (id, depth) => chosen.get(id) ?? depth < levels),
    [roots, chosen, levels],
  );

  useEffect(() => {
    const mounted = albero.mount(document, {
      label,
      fill: true,
      readable: look.readable,
      wholeFit: 0.1,
    });
    host.current?.append(mounted.viewport);
    tools.current?.replaceChildren(...mounted.controls);
    setSheet(mounted);
    return () => {
      mounted.detach();
      mounted.viewport.remove();
    };
  }, [label, look]);

  const shape = rows.map((r) => r.id + ">" + r.parent).join("\n");
  const graph = useMemo(() => {
    const laid = layTree(rows, look);
    const segments = strati.mergeSegments(laid.edges);
    return { ...laid, segments, junctions: strati.junctions(segments) };
  }, [shape, look]);

  useEffect(() => {
    if (!sheet) return;
    const was = sheet.graph();
    const byId = new Map(rows.map((r) => [r.id, r]));
    const fold = (r: TreeRowData) => {
      setChosen((prev) => new Map(prev).set(r.id, !r.open));
      if (!r.open) drawing.open(r.id);
    };
    sheet.show({ ...graph, nodes: graph.nodes.map((n) => ({ ...n, kind: "staff" })) });
    sheet.drawCards(was && new Map(was.nodes.map((n) => [n.id, n])), {
      node: (box) => cardOf(sheet, byId.get(box.id) as TreeRowData, box, drawing, fold),
    });
    sheet.drawLines(drawing.selected, strati.mergeSegments);
    if (!was) sheet.scheduleFit();
  }, [sheet, graph, rows, drawing]);

  return (
    <div className="ordine ot-picture">
      <div className="ordine-tools" ref={tools} />
      <div ref={host} />
    </div>
  );
}
