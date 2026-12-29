import type { TreeRowData } from "./tree-rows";
import type { TreeTone, TreeWord } from "./tree-source";

const PIXELS: Record<TreeTone, string> = {
  idle: "..#####.. .#.....#. #.......# #.......# #.......# #.......# #.......# .#.....#. ..#####..",
  active: "..#####.. .#.....#. #..###..# #.#####.# #.#####.# #.#####.# #..###..# .#.....#. ..#####..",
  waiting: "..##.##.. .#.....#. #.......# #.......# ......... #.......# #.......# .#.....#. ..##.##..",
  blocked: "..#####.. .#######. ######### ######### #.......# ######### ######### .#######. ..#####..",
  good: "..#####.. .#######. #######.# ######.## #.###.### ##.#.#### ###.##### .#######. ..#####..",
  bad: ".##...##. ####.#### .#######. ..#####.. ...###... ..#####.. .#######. ####.#### .##...##.",
  off: "......... ......... ......... .#######. .#######. .#######. ......... ......... .........",
};

const pathOf = (drawing: string): string =>
  drawing
    .split(" ")
    .flatMap((line, y) => [...line.matchAll(/#+/g)].map((run) => "M" + run.index + " " + y + "h" + run[0].length + "v1h-" + run[0].length + "z"))
    .join("");

const MARKS = Object.fromEntries(Object.entries(PIXELS).map(([tone, drawing]) => [tone, pathOf(drawing)])) as Record<TreeTone, string>;

export function StateMark({ tone }: { tone: TreeTone }) {
  return (
    <svg className="zr-ti-svg" data-tone={tone} viewBox="0 0 9 9" width="18" height="18" shapeRendering="crispEdges" aria-hidden="true">
      <path d={MARKS[tone] ?? MARKS.idle} fill="currentColor" />
    </svg>
  );
}

export function Words({ words }: { words: readonly TreeWord[] | undefined }) {
  return (
    <>
      {words?.slice(0, 3).map((t, i) => (
        <span key={i} className="zr-ti-tag" data-tone={t.tone}>
          {t.word}
        </span>
      ))}
    </>
  );
}

export function railsOf(rows: readonly TreeRowData[], pos: readonly number[], size: readonly number[]): boolean[][] {
  const more: boolean[] = [];
  return rows.map((r, i) => {
    more[r.depth] = pos[i] !== size[i];
    return more.slice(1, r.depth + 1);
  });
}

export function ItemRow({ row, rails, onFold }: { row: TreeRowData; rails: readonly boolean[]; onFold: (() => void) | undefined }) {
  const item = row.item;
  if (!item) return null;
  return (
    <>
      {rails.map((on, i) => (
        <span key={i} className="zr-ti-rail" data-on={on ? "" : undefined} data-elbow={i === rails.length - 1 ? "" : undefined} aria-hidden="true" />
      ))}
      <span className="zr-ti-mark" data-stem={row.open ? "" : undefined}>
        <StateMark tone={item.state.tone} />
      </span>
      <span className="zr-ti-text">
        <span className="zr-ti-title">{row.shown?.label ?? row.label}</span>
        <span className="zr-ti-meta">
          <span className="zr-ti-state" data-tone={item.state.tone}>
            {item.state.word}
          </span>
          {item.who && <span className="zr-ti-who">{item.who}</span>}
          <Words words={item.tags} />
          {item.fault && (
            <span className="zr-ti-tag" data-tone="bad">
              {item.fault}
            </span>
          )}
        </span>
      </span>
      {row.expandable && (
        <span
          className="zr-ti-fold"
          aria-hidden="true"
          onClick={(e) => {
            if (!onFold) return;
            e.stopPropagation();
            onFold();
          }}
        >
          <span className="zr-ti-caret" />
        </span>
      )}
    </>
  );
}
