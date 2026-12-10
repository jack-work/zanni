# The layered tree

`web/src/layered/` draws a tree of boxes in layers on a scrollable, zoomable
canvas. It knows nodes, edges, cells and a renderer slot, and nothing about
what the boxes stand for. Order's graph (`web/src/order/graph-page.tsx`) draws
with it. (The family tree draws with `albero`, the command map; see
`docs/albero.md`.)

## Model

- A node has an `id`, a `kind`, a `label`, a `sub` line and an optional `tone`.
  The canvas gives its box the classes `og-node og-<kind> og-tone-<tone>`, so a
  consumer styles kinds and tones in its own stylesheet.
- An edge joins `a` to `b`, has a `kind` and an optional `label`.
- A cell is one group of a layer: a `top` row and a `main` row of node ids, an
  `anchor` in the main row that the cell centres on, and a `parent` cell. A
  cell's children sit in the next layer, packed as a tidy tree under it, in the
  order the cells are listed.

## Layout and route (`layout.ts`, `route.ts`)

`layered(graph, { height, rank })` returns the boxes, the fitted text, the
routed edges and the bounds. `height(node)` gives each box its height; `rank`
orders edges that share a side of a box. `route.ts` draws each edge through a
visibility graph around the boxes, within a work budget, and falls back to a
plain curve once the budget is spent.

## Stage (`stage.tsx`, `layered.css`)

`<Stage>` draws the layout as SVG in a scrolling box with zoom out, fit and
zoom in. Props: the `graph` and its `layout`; `kinds`, each edge kind's style
(`dash`, `arrow`); an accessible `label`; the `centre` node shown first;
`phoneFloor`, the smallest scale a narrow screen fits to before it scrolls;
`selected`, `on` (edge kinds shown), `dir`, `anim` and `hits`; `onSelect`; and
`node`, the renderer slot, which draws a node's box and text (`plainNode` by
default: a rounded box, the label and the sub line). Selecting a node dims
what it does not touch and scrolls it into view until the reader scrolls or
zooms.
