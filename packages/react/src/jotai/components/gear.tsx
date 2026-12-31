const TEETH = [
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
];

const PATH = TEETH.flatMap((line, y) => [...line.matchAll(/#+/g)].map((run) => "M" + run.index + " " + y + "h" + run[0].length + "v1h-" + run[0].length + "z")).join("");

export function Gear() {
  return (
    <svg viewBox="0 0 11 11" width="22" height="22" shapeRendering="crispEdges" aria-hidden="true">
      <path d={PATH} fill="currentColor" />
    </svg>
  );
}
