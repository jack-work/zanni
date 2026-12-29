# order trees

The order page opens on `#/tree/queue`: every August queue the
reader may see, one branch for each owner, live. One view draws any hierarchy;
what it shows comes from a source.

## Address

- `#/`, `#/tree/queue`: every queue. The page reads the forms whose name in
  figaro's listing begins with `august index `. The owner is the one named
  inside; when an owner has two, the `august-index` key of the role form decides.
- `#/tree/queue/<form>,<form>`: the queues of these index or role forms in one
  tree, without a branch for the owner.
- `#/tree/august/<form>`: one issue with everything under it.
- `#/tree/questions`: only what waits for a person: the open questions of every
  queue, the urgent first, one branch for each person when there are several.
- `#/tree/roles`: the chartered seats, each under the one it reports to, with the
  figaros at work under their holder.
- `#/tree/story`: a made-up mill that changes by steps, for a look at the view.
- `/<node>` behind any of them opens that node (`all` is the root of every
  queue: `#/tree/queue/all/<node>`).

An address of the former issues page, `#/issues...`, opens the queues.

The bar links the Command map where `data-map` on `#app` says, `chart/` as
built; a host that serves it elsewhere rewrites the attribute, and without one
there is no link.

## The view

`TreeView` in `packages/react` takes a `TreeSource` (`tree-source.ts`): a flat
list of nodes with a parent, a title and a state, a word when the list changes,
and a detail for one node. It knows no source and no figaro client, so another
app can take it as it is. Everything is drawn as text; only a link a source
names, https alone, can be tapped.

What was folded, chosen and scrolled to stays when the list changes. A change
waits while a finger is on the tree or the page scrolls. New rows grow in and
changed rows are lit for a moment; with reduced motion they are only lit.

`draw` lets the page draw the same nodes its own way. `tree-picture.tsx` does,
on the sheet of the Command map (`albero`): cards and lines, drag, pinch and
Fit, loaded only when it is asked for. `tree-layout.ts` places them: a single
root stands over its children side by side, everything below hangs under its own
parent on a rail; on a narrow screen all of it hangs. No two parents' lines
share a point. `?as=picture` behind an address
opens it; it needs `ordine.css`.

## Answering

A source may offer actions on a node (`actions`, `act`); the view draws them
under the text and knows none of them. The one there is answers an open
question: with options a tap chooses and a second one sends, with a word if he
likes; without options he writes. The reply is a sentence, shown as text; when
none comes the page says that it does not know, and never sends twice by itself.

`answer.ts` posts `{issue, title, option, text}` to the address in `data-answer`
on `#app`. Without the attribute no real question offers an answer; the
made-up mill always does, and keeps the answer to itself.

## Sources

A source draws from what was read and gives a `Drawn` (`drawn.ts`).
`roles-tree.ts` draws the seats, `august.ts` the issues: `augustTree` for one issue, `queueTree` for
index forms. Both are functions of what was read and the time. `tree-forms.ts`
reads and follows the forms they ask for, lets go of the others, keeps the last
reading while a form is read again, and sets a clock for the next claim that
runs out, since that changes no form.

A queue is drawn from its index forms alone. An issue's own form, and the forms
of its long texts, are read when it is opened. The index says `CLAIMED` after a
claim has run out; the source works that out from `until`.

A form that is closed to the reader, not found, unreadable, listed twice, in a
ring or no form id is one line with the reason; the rest of the tree stays. A
tree has at most 5000 nodes, and the view says how many it left out.

## Tests

`test/order-august.test.ts` pins the reading, on made-up forms copied from
August's `testdata/stored.json`; `test/tree-view.test.tsx` the view;
`test/tree-app.test.tsx` the page against the fake gateway;
`parity/order-trees.spec.ts` the page in Chromium, WebKit and Firefox.
