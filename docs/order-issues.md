# order issues

Read-only. `#/issues` on the order page shows praxis issues as live trees,
beside the graph and replacing nothing. It reads through the same
`AriaClient` as the graph and holds no store: `boundFormAtom` gives each form,
`issue-tree.ts` folds them into nodes, and the page changes when a form does.
The tree grows and nodes change status while it is open; nothing polls.

## Address

- `#/issues`: the tree of every roots form.
- `#/issues/<form>`: the same tree with that node selected and its branch open.
  A form the roots forms do not list is climbed to its top by `parent_form`, so
  one issue can be opened before any roots form exists.
- `#/issues/pending:<id>`: a split child that has no form yet. When its form
  appears the node is the real one and the address is rewritten to its form.
- `?roots=@a,@b` names the roots forms. The default list, `ROOTS_FORMS` in
  `issues-route.ts`, is empty until the form's name is fixed in ebac.
- `?demo` and `?demo=paused`: see Demo.

## What it reads

A roots form carries rows `{form, topic, status, updated_at}`, either as
`rows: [...]` or keyed, newest first. An issue form carries the `praxis.*` keys
of `internal/praxis` in ebac, nested or flat, plus `praxis.parent_form` and
`praxis.children[]` entries `{id, number, k, summary, status, state, form}`.
The page walks `children[].form` and never derives a form id from a number.

- A child entry with `state: pending` and no form is drawn from the entry
  (italic) and becomes the real node when its form appears.
- A child entry with a number and no form is drawn from the entry and flagged
  "no form": it cannot be followed.
- A form that is closed to the reader, not found, unreadable, without praxis
  keys, already shown elsewhere in the tree, or already above itself (a cycle)
  is drawn as a leaf with the reason on its row and listed under the toolbar.
  The rest of the tree stays.

## Reading it

A row has a glyph and a word for the status (claimed, split, in-progress,
handoff, pr-open, done, resolved, pending), its `[k-n]` and its summary. Done
and resolved branches are folded until opened. Arrows move, right or enter
opens, left closes or climbs to the parent, enter selects. The selected node
is the address. The detail shows summary, delivers, status and reason,
assignee, PRs, the path `[k-n]` of its ancestors and itself, form and parent,
its pieces, and the leaf keys (files, verify, must_not_break, size, risks,
needs, mutation, why, approach, and the rest of the quality keys) when the
form carries them. It sits beside the tree at 900px and wider and in a sheet
below that.

## Demo

`?demo` replaces the gateway with an in-browser fake door and a script
(`issues-demo.ts`) that writes invented forms into it: two trees, a split into
pending pieces, the pieces created, one split again, statuses moving to done,
one piece listed whose form never exists. A strip names the step and offers
pause, next and restart. `?demo=paused` waits for next. Nothing in it is copied
from a store, and a test fails if a real handle or product name enters it.

## Waiting on

- the roots form's name and shape in ebac, and `parent_form` and
  `children[].form` written at mint;
- read grants for the order gateway principals on those forms. Until then the
  page says the roots form cannot be read.
