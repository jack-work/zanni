const pathOf = (rows: readonly string[]): string =>
  rows.flatMap((line, y) => [...line.matchAll(/#+/g)].map((run) => "M" + run.index + " " + y + "h" + run[0].length + "v1h-" + run[0].length + "z")).join("");

const GEAR = pathOf([
  "....###....",
  ".##.###.##.",
  ".#########.",
  "..###.###..",
  "####...####",
  "###.....###",
  "####...####",
  "..###.###..",
  ".#########.",
  ".##.###.##.",
  "....###....",
]);

const LENS = pathOf([
  "...####....",
  ".##....##..",
  ".#......#..",
  "#........#.",
  "#........#.",
  "#........#.",
  ".#......#..",
  ".##....##..",
  "...####.##.",
  ".........##",
  "..........#",
]);

function Pixels({ path, size }: { path: string; size: number }) {
  return (
    <svg viewBox="0 0 11 11" width={size} height={size} shapeRendering="crispEdges" aria-hidden="true">
      <path d={path} fill="currentColor" />
    </svg>
  );
}

export const Gear = () => <Pixels path={GEAR} size={22} />;
export const Lens = () => <Pixels path={LENS} size={22} />;
