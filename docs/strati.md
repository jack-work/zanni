# Strati

Reusable Sugiyama layered graph layout engine and Figaro forms projection
helper. Zero runtime dependencies, no DOM requirement, deterministic output.

## Use

Load `assets/strati/strati.js` (`window.strati` / `window.zanni.strati`) or
`require('./assets/strati/strati.js')` in Node. It can also be injected via
`zanni-inline --component strati` with `<!-- zanni:strati -->`.

```js
const result = strati.layout({
  nodes: [
    { id: 'root', width: 224, height: 104 },
    { id: 'eng', width: 224, height: 118 }
  ],
  edges: [
    { from: 'root', to: 'eng' }
  ]
}, {
  routing: 'orthogonal',
  width: 1160,
  maxColumns: 4,
  nodeGap: 36,
  layerGap: 68
});
```

## Phases and options

1. **Ranking and cycle policy.** By default (`allowCycles: false`), cycles are
   refused so authority graphs never invert an edge. Setting `allowCycles: true`
   identifies DFS back-edges for longest-path ranking and restores original
   direction with `reversed: true` on the routed edge. Optional `node.band`
   partitions nodes into ordered architectural bands before local ranking.
2. **Width-bounded physical tiers.** Logical ranks wrap into physical rows
   bounded by `maxColumns` (default `4` in orthogonal mode, `Infinity` in
   bundled mode) and the pixel `width` budget. Wrapped rows do not invent
   intermediate supervisors.
3. **Dummy chains and crossing reduction.** Edges spanning multiple physical
   rows split into virtual dummy chains (`dummyWidth`, default `8`). Alternating
   downward and upward barycentric sweeps (`sweeps`, default `24`) retain the
   minimum crossing count with stable tie-breaking.
4. **Coordinate assignment and routing (`routing`).**
   - `'orthogonal'` (default): centered column grid with inter-column vertical
     channels and disjoint exit/entry horizontal tracks. Returns merged shared
     `segments` and `junctions` per source owner.
   - `'bundled'`: isotonic block coordinate solver (weighted toward straight
     dummy chains), distributed side ports (`t`, `b`, `l`, `r`), dummy-chain
     `waypoints`, cubic Bezier SVG path `d` and `mid` label anchors.
5. **Hubs (`graph.hubs`, orthogonal only).** A hub is
   `{ id, sources: [a] | [a, b], targets: [...] }`: one or two sources whose
   strokes leave together and reach every target. Sources share a row (a
   source with no incoming edge joins the other's row) and targets sit below
   it, usually on the next row; a target further down keeps a slot in each
   row its stroke passes, with a lane of its own in each gap where it moves
   sideways. Rows do not wrap; a graph whose hubs cannot all be seated so
   throws. Two sources sit side by side, a node that is a source of two
   hubs between the two others. Instead of the column grid, each row keeps
   its order and slides: targets centre under their hub's port, sources over
   their targets, alternating down and up three times. Two sources side by
   side get a join between their cards and a port at its midpoint; a hub of
   one source (or two that cannot sit together) gets a port on the card's
   bottom edge. Every hub drops from its port to a bus lane of its own in the
   gap below, then onto each target's top centre, so no two hubs share a
   segment. The result adds `hubs` (`{ id, sources, targets, port }`) and
   `joins` (`{ hub, sources, points }`); a hub's strokes are edges
   `{ from: hub id, to: target, hub, via: sources }`, and `segments` merges
   each hub's strokes, its join included. The family tree feeds its couples
   and children as hubs (`web/src/tree/families.ts`): a couple is a hub's two
   sources, its children the targets, the join the marriage line.
   `branchGap` (default `nodeGap`) is the space between two neighbours in a
   row that hang from different hubs (cousins), so each family's row reads
   as one block; neighbours from one hub keep `nodeGap`. A married-in source
   counts with its partner's family.
7. **Row alignment (`rowAlign`).** `'top'` (default) puts every card's top on
   its row's top; `'middle'` centres smaller cards on the row, so a
   marriage line between a full card and a smaller one stays level.
8. **Secondary obstacle-avoiding routing.** `strati.routeOrthogonal(graph, edge)`
   routes peer or handoff edges orthogonally around placed node boxes using A*.

## Deriving from Figaro forms

`strati.fromForms(snapshot, options)` (also exposed as `ordine.fromForms`)
projects a public hierarchy model and Sugiyama `{ nodes, edges }` from a Figaro
forms snapshot (`{ root, forms, topology, arias }`):

- Allowlists only public role fields (`id`, `handle`, `role-name` / `name`,
  `parent`, `reports-to`, `charter`, `summary`, `owns`, `boundary`, `lifecycle`,
  `target_aria`), stripping `system.*`, `handoff` and private keys.
- Folds `routing-alias` forms and companion forms sharing a `target_aria` onto
  their primary standing seat (`foldAliases: true` by default), recording folded
  aliases on `role.aliases` and `role.owns`.
- Excludes inactive or unbound seats unless `includeInactive: true`.
- Resolves live occupant handles/mantras from `arias` and transient worker
  descendants via `@topology` (falling back to `aria.parent`), omitting
  retired/reaped and `SUCCEEDED:` predecessors by default.
- Generates declared `ui` and `deployment` handoff edges when `uiOwner` or
  `deploymentOwner` is supplied.
- Reads a role form's `lanes` key (lane name to captains-log handle) onto
  `role.lanes` as `{ name, handle }`. A lane is not a role.
- Keeps the charter's lines, takes `owns` from its `**Owns:**` list when the
  form has no `owns` key, and orders siblings by title so the chart does not
  follow form ids.

## Checks

```sh
node test/strati.test.js
node test/strati-edges.test.js
```

`test/fixtures/strati-edges.json` states graphs (the tree's demo family,
cousins marrying across two families, a single parent, ordine's specimen) and
what their strokes must satisfy: no two owners share a segment, no stroke
crosses a card, every stroke leaves its source's border or its hub's port
and lands on its target's border (a hub's target at its top centre), and
every pair of sources sits side by side.
