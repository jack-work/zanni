# Albero

The tree map ordine's command map is drawn with, as a component of its own. It
places cards on a sheet from a graph that is already laid out, draws its
orthogonal strokes with junction dots and arrow tips, and gives the sheet a
dotted grid, drag and touch pan, pinch, wheel and button zoom with a percent
readout, and Fit. It knows nodes, edges, groups and labels, and nothing about
what they stand for. Ordine (the order's command map) and the family tree
(`web/src/tree/`) are its two users; each lays out its own graph (ordine its
fixed sheet, the tree with `strati.layout`) and fills the cards.

## Use

Load `assets/albero/albero.js` (`window.albero` / `window.zanni.albero`) after
`strati.js`. Its classes are the command map's own (`ordine-viewport`,
`ordine-node`, `ordine-pick` and so on) and `ordine.css` styles them, so a page
wraps the map in an element with class `ordine`.

```js
const map = albero.mount(document, { label: 'Family tree. Drag to pan.' });
toolbar.append(...map.controls);          // zoom out, percent, zoom in, Fit
stage.append(map.viewport);
map.show(graph);                          // { width, height, nodes, edges, segments, junctions, groups?, labels? }
map.drawCards(null, { node: box => map.card(spec, box) });
map.drawLines(selectedId, strati.mergeSegments);
map.fit();
```

- `graph.nodes` are boxes `{ id, kind, x, y, width, height }`; `kind` names the
  card class (`ordine-root`, `ordine-lead`, `ordine-staff`). `graph.edges` carry
  orthogonal `points`; `segments` and `junctions` are their merged strokes
  (`strati.mergeSegments`, `strati.junctions`). A graph laid out with hubs
  (`strati.layout` with `hubs`) also carries `joins`, the strokes between a
  hub's two sources; picking a card lights every edge that names it in
  `from`, `to` or `via`, and the joins it is a source of.
- `map.card(spec, box)` is the card: `title`, a subline (`mark` for its status
  square, `line`, then a `flag {text, tone}` or a `state`), a `summary` clipped
  to two lines, an optional `footer {text, label, expanded, tip, onToggle}`, the
  `picked`, `open`, `match` and `quiet` marks, `tip`, and `onPick`.
- `drawCards(before, { node, group })` places the cards (and groups and labels),
  animates moves from the boxes in `before`, and keeps keyboard focus on the
  card it was on. `drawLines(selected, merge, extra)` draws the strokes, the
  selected node's strokes over them, and lets `extra` add more.
- Options: `label` (the sheet's accessible name), `ready()` (whether the map is
  showing, so Fit can measure it), `sheet()` (the height Fit fits to), `minFit` (the smallest zoom the
  first fit goes to, .55 by default, so cards stay readable; in `fill` mode
  without a lens the first fit is at least `readable`), `wholeFit` (the
  smallest zoom the Fit button goes to, `minFit` by default), `fitTip`,
  `whole` (a label: Fit then goes back to the readable first fit and a second
  button with this label zooms out to `wholeFit`; `wholeTip`), `inset()`
  (`{top, bottom}`, px the fit and the focus keep clear at the top and the
  bottom of the viewport, for a title or a sheet laid over the map), `uncut` (true, or a function asked at each fit: every fit that is not held
  (the first, Fit, `whole`, a resize) nudges the pan, and the zoom down
  toward `readable`, so the fewest cards cross the viewport's edge; none when a
  pan within half the viewport allows it), `onCamera({held})` (called on every
  pan or zoom).
- `fill: true` makes the map fill its container: Fit fits into the viewport,
  a plain wheel pans, pan stops when the focus reaches the sheet's
  edge, and a drag that starts on a card pans once it moves more than 12 px
  in any direction (a shorter drift is still a tap). The pointer click that
  ends a drag is dropped; a keyboard click is never dropped.
- `lens: lente.create()` (`assets/albero/lente.js`, implies `fill`) bends the
  sheet like a fisheye around the focus, the viewport's centre: cards
  near it keep the zoom's size, cards further out move in and shrink, per axis
  and separably, so level and upright strokes stay level and upright. Strokes
  are bent point by point, a point on a card moving with the card, so they
  stay joined. The first fit keeps every card at least `readable` (an on-screen
  scale, 0 by default) and tunes the lens per axis to show as much as that
  allows, zooming out as far as `readable` itself if that keeps the whole
  sheet; when the sheet is still wider, `anchor()` (a node id) is centred and
  the sheet's top shown. The Fit button shows the whole sheet, however small,
  unless `whole` is set: then Fit goes back to the readable fit and the
  `whole` button shows the whole sheet.
  Group regions and labels follow the bend (a region by its warped corners, a
  label by the local scale). Only transforms and stroke coordinates change
  per frame; no layout. Reduced
  motion turns the lens off. `lente.create({ ease: { from, to } })` fades the
  lens out as the zoom climbs from `from` to `to`: past `to` it is a plain
  zoom, since every card near the focus is readable already.
- `graph.units` (arrays of node ids) are the lens's units: the cards of one
  unit that sit side by side in a row bend as one block, one scale for all
  and their spacing kept, instead of each card on its own distance from the
  focus. A unit split by another card in its row becomes two blocks; a card
  in no unit is a block alone. Strokes that leave a block follow it, and a
  stroke between two blocks that bend differently takes a level jog midway.
  The tree passes each family's children with their married-in spouses.
- `steady: true` keeps the camera when the viewport changes its size, instead of
  fitting again: a pane that opens beside the map moves nothing, and the card
  `anchor()` names is brought back in if it fell outside. A finger left over from
  a pinch goes on panning.
- `grab: { lift(id, touch), move(id, dx, dy), drop(id, dx, dy), cancel(id) }`
  lets a card be moved by hand: with a mouse at once, with a finger after a hold
  of 340 ms; before that the drag pans. `lift` returns false to refuse, and the
  drag pans. `dx` and `dy` are in the sheet's own units, whatever the zoom, and
  hold while the map pans under the card, as it does near the viewport's edge.
  Escape or a lost pointer cancels. The map moves no card itself: the user of
  `grab` draws the move and lays out the new place.
- `frame()` names a stretch `{x, width}` of a sheet too wide for the viewport: the
  first fit puts it in the middle, whole, zooming out for it if need be. The tree
  picture gives a family's first couple.
- `inset()` may also carry `left`, for a toolbar over the map's side.
- `fillWhen` (a media query) limits `fill` and the lens to while it matches:
  outside it the map keeps the framed fit, unbent. The viewport carries the
  class `ordine-fill` while filling, so a page can lay itself out around it.
  Ordine passes `(max-width: 680px)`.
- `albero.reframe(change)` is the camera's rule after a change: `{ kind: 'show' }`
  fits, `{ kind: 'pick' }` keeps the camera, and `{ kind: 'resize', from, to,
  fill }` keeps it only for a fill map whose width is unchanged and whose
  height moved under 120 px (a phone's URL bar), else refits. The map applies
  it to every resize it sees; a page asks it before refitting on a redraw.
- `map.detach()` removes every listener it added, including those a user added
  with `map.listen`.

## What `mount` returns

- `viewport`, the sheet's element (holds the scene; a page appends its own notes
  to it), `scene`, `cards` and `lines` (the SVG the strokes go in), and
  `controls`, the zoom out, percent, zoom in and Fit elements for a toolbar,
  then the `whole` button when that option is set.
- `show(graph)` takes a laid-out graph and sizes the scene; `graph()` returns it.
- `drawCards(before, { node, group })` and `drawLines(selected, merge, extra)`
  draw; `extra` receives `{ lines, svg, tip, polyline }` to add strokes of its
  own (ordine's handoffs).
- `bend()` reapplies the lens now (it runs on every camera move).
- `centreOn(id)` pans that card to the focus (the middle of the room the
  inset leaves) and holds the camera there, so the next fit keeps it.
- `show(graph, keep)` with a card's id holds that card where it is on the screen
  while the graph changes around it, and returns `{x, y}`, how far the sheet
  moved for it: take it off the boxes given to `drawCards` as `before`.
- `glideTo(id, least)` moves the camera to a card, zooming in to `least` if it is
  further out; `bringIn(box)` moves it only as far as the box needs to be seen;
  `fitAll()` is what the Fit button does.
- `stand({ zoom, x, y })` puts the camera there at once, as if a hand had moved it;
- `fit()` fits now, `scheduleFit()` on the next frame (call it after a redraw);
  `clear()` empties the sheet; `detach()` removes every listener.
- The helpers it builds with, for a consumer's own elements: `el`, `svg`,
  `button`, `tipped`, `place`, `listen` (listeners added through `listen` are
  removed by `detach`), and `card(spec, box)`.

## In React: TreePicture

`TreePicture` in `zanni-react` draws nested `TreeNodeData` on this map and lays
it out itself: a level of up to six children side by side, a wider one
downwards. It holds no state of the tree. The page gives `open(node, depth)`,
`chosen` and `places`, and hears `onToggle(node, open)`, `onChoose(id)`,
`onPlace(id, x, y)` and `onTidy()`. A place is the card's corner measured from
its parent's corner, so a branch follows its head. Without `onPlace` no card can
be lifted. The handle has `show(id)`, which unfolds the way to a card through
`onToggle`, goes there and lights it, and `fit()`. `item.face` picks the look of
a card by its kind; `item.look` may carry `color`, `layout` and a resting place.
Its styles are `tree-picture.css`, after `ordine.css`.
