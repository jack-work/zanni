# tips

The rest-to-lock tooltip engine. A tip opens when the pointer rests on a
trigger, a bar fills along its top, and when the bar is full the tip locks:
the pointer can cross into it, select its text, drag it by the head and hover
triggers inside it for a second level. A click pins it. Esc closes the top tip.

```html
<link rel="stylesheet" href="v2/z2-tokens.css">
<link rel="stylesheet" href="tips/tips.css">
<script src="tips/tips.js"></script>
<script>var tips = z2.tips();</script>
```

or `<!-- zanni:tips -->` with `zanni-inline`. One ES5 script and one
stylesheet, no build step, works from `file://`. `tips.js` adds `tips` to the
`z2` global and leaves anything else on it alone, so it loads before or after
`z2.js` and `z2-scope.js`.

The stylesheet reads the v2 tokens and does not carry them. Link
`v2/z2-tokens.css` first, or define the `--z-*` properties the manifest lists
under `tokens`. Action buttons wear `z2-btn`, which is `z2-control.css`'s;
without it they are plain buttons.

## Triggers

- `data-tip-text="..."`: the sentence. The title is `data-tip-title`, else
  the trigger's own label or text when it is short and differs from the
  sentence, else no title line.
- `data-tip="template-id"`: clones a `<template>` (or any element) as the
  body; the title is `data-tip-title`, else the template's `data-title`.
- `.z2-term`: a dotted term. A click on a term pins its tip.
- `tips.bind(node, fn)`: `fn(node)` returns a spec when the tip opens.

A spec is `{ title, body, kv, actions }`: `body` a string or a node, `kv` a
list of `[key, value]` rows, `actions` a list of `{ label, onClick,
closeOnRun }` buttons.

## Engine

`z2.tips(opts)` makes one engine; make one per page.

| option | default | what it does |
|---|---|---|
| `lockDelay` | 700 ms | rest before a tip locks; 0 locks at once |
| `hoverIntent` | 110 ms | rest before a tip opens |
| `skipDelay` | 500 ms | after a close, the next tip opens without the wait |
| `bridgeGrace` | 340 ms | a locked tip waits this long for the pointer to arrive |
| `swapGrace` | 320 ms | a locked tip in a group waits this long before it is replaced |
| `storeKey` | `z2.tips` | localStorage key that remembers `setEnabled` |
| `enabled` | true | start disabled with `false` |

The engine returns:

- `openAt(cfg)`: open from code. `cfg` takes `key`, `spec` or `build()`,
  `anchor`, `anchorRect`, `depth`, `group`, `lockDelay`, `pin`,
  `forceReplace`. Same `key` again keeps the open tip; same `group` swaps its
  content in place.
- `bind(node, fn)`, `setEnabled(on)`, `enabled()`, `silent(fn)` (a focus
  inside `fn` opens no tip), `leaveKey(key)`, `leaveGroup(group)`,
  `closeAll()`.

## Behaviour

`hoverIntent` is the rest before a tip opens (Scope uses 250). `skipDelay` is
the window after a tip closes in which the next one opens at once, so a sweep
across a row of cards does not flash and a second look does not wait.
A tip opened by keyboard focus leaves when focus does, unless it is pinned or
the pointer is inside it. While open, a tip is its trigger's
`aria-describedby`.

One pinned tip per depth: a pinned tip stays until Esc, its close button or a
new pin replaces it. Middle click pins too.

On touch, a tap on a term, heading or cell pins its tip and a tap elsewhere
closes it; a button, link or field acts on tap and shows its tip on a half
second press. On a viewport 520px wide or less a tip is a sheet across the
bottom, kept clear of the row it describes and of `--z-sticky-h`.

Each depth has one positioning rule in the first readable stylesheet, reused
for every tip, so tips carry no inline style and `style-src 'self'` holds.
While `z2.holdGuards` holds a right press (`html.z2-rhold`), unlocked tips are
hidden.

## Knobs

| property | default | what it does |
|---|---|---|
| `--z-unfold` | 150ms | the unfold as a tip appears; off under reduced motion |

Example: examples/tips.html. Browser test: test/tips.test.py (hover, rest to
lock, click to pin, Esc, templates, `bind`, `openAt`, `setEnabled`, and a
removed-stylesheet negative control); checks.tips runs it in Chromium.
test/tips.test.js covers locking, nesting, clamping and slot reuse in node.
