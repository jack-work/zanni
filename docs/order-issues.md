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
- `?roots=@a,@b` names the roots forms and replaces the default list,
  `ROOTS_FORMS` in `issues-route.ts` (empty today). ebac names a repo's roots form
  `@ebac-gh-cache-<repo>-roots`, the repo name lower-cased with anything
  outside `a-z0-9-` turned to `-`.
- Every queue form the graph enumerates may name a roots form in its
  `issue_roots` key (`@<form>`); those are read too, besides `?roots=` or
  `ROOTS_FORMS`.
- `?demo` and `?demo=paused`: see Demo.

## What it reads

A roots form carries rows `{form, topic, status, updated_at}`, either as
`rows: [...]` or keyed, newest first. An issue form carries the `praxis.*` keys
of `internal/praxis` in ebac, nested or flat, plus `praxis.parent_form` and
`praxis.children[]` entries `{id, number, k, summary, status, state, form}`.
The page walks `children[].form` and never derives a form id from a number.
The parent is `praxis.parent_form` only: an ebac issue form also carries a
top-level `parent_form`, which names its critic's register, not an issue.

- An issue 0 nested under a piece is listed in the roots rows and in no
  `children[]`. It is hung under the node its `parent_form` names when that
  node is in the tree, and stays a root otherwise.
- A form listed as somebody's child is drawn under that parent, never also
  as a root, whichever roots form lists it first, unless the child disagrees.
  Its own `praxis.parent_form` decides when it names a form in the tree that
  lists it (or, for a roots row, any form in the tree); a child without one
  that a roots row lists stays a root, and so does one that two or more forms
  list, so the order of the roots rows never picks its parent. A claim the child disagrees with is
  drawn under the claimer as a leaf, "shown elsewhere", and listed under the
  toolbar; it does not move the child.
- A child whose `parent_form` names a form outside the tree, or one that does
  not list it, is drawn under its lister with its pieces, flagged
  "parent_form names another form". Every form the page reaches is drawn in
  full once.
- Work-order keys: `praxis.owner` (seat title), `praxis.lane` (aria id),
  `praxis.queue {form, entry, state, priority, attention, state_at}` and
  `praxis.blocked_by [@form, ...]`. A form without `praxis.status` is drawn
  with its queue state (posted, claimed, in-progress, review, blocked, done,
  cancelled).
- A child entry with `state: pending` and no form is drawn from the entry
  (italic) and becomes the real node when its form appears.
- A child entry with a number and no form is drawn from the entry and flagged
  "no form": it cannot be followed.
- `children[].form` is followed only when it is a form id, `@` and 32
  lower-case hex; any other value is drawn from the entry as "not a form id".
  An issue shows and follows at most its first 500 entries (`CHILDREN_CAP`);
  its row, its detail and a note under the toolbar say how many more it lists.
  A roots row's form and a `parent_form` climbed from an address are checked
  the same way: a row with a bad id is drawn as a root that says so and is not
  read, and the climb stops below a bad id.
  The page as a whole follows at most 5000 roots rows and entries
  (`FOREST_CAP`), nearest the roots first; past that an issue's row and detail say how many of its entries
  were left, and a note under the toolbar gives the total. The problems note
  names the first 20 forms and counts the rest.
- A form that is closed to the reader, not found, unreadable, failing to read, without praxis
  keys, already shown elsewhere in the tree, or already above itself (a cycle)
  is drawn as a leaf with the reason on its row and listed under the toolbar.
  The rest of the tree stays. A read the gateway refuses is "closed to you";
  one that answers "not found" (deleted, never minted, or hidden by a grant)
  is "not found", as is a form deleted while it is followed. A failed read
  whose message names neither a refusal nor a missing form is "read failed". Leaf keys that
  are empty (the praxis CLI writes `contract: ""`) are not shown.

## Reading it

A row has a glyph and a word for the status (claimed, split, in-progress,
handoff, pr-open, done, resolved, pending), its `[k-n]` and its summary. A root
under way opens by itself; settled roots and everything below the first level
stay folded until opened, except the selected node's trail. Past 400
visible rows the tree draws only the rows near the view, with spacers for
the rest; arrows and a selected node far down bring their rows in. Arrows move, right or enter
opens, left closes or climbs to the parent, enter selects. The selected node
is the address. The detail shows summary, delivers, status and reason,
assignee, PRs, the path `[k-n]` of its ancestors and itself, form and parent,
its pieces, and the leaf keys (files, verify, must_not_break, size, risks,
needs, mutation, why, approach, and the rest of the quality keys) when the
form carries them. Owner, lane, queue state, priority, attention and a link
to the queue entry in the graph show when the form carries them, with
blocked by and blocks as links. A blocked row carries a dashed `⟵ n` tag; with
a node selected, its blockers and the nodes it blocks are outlined. It sits beside the tree wider than 900px and in a sheet
at 900px and below.

## Demo

`?demo` replaces the gateway with an in-browser fake door and a script
(`issues-demo.ts`) that writes invented forms into it: two trees, a split into
pending pieces, the pieces created, one split again, statuses moving to done,
one piece listed whose form never exists. A strip names the step and offers
pause, next and restart. `?demo=paused` waits for next. Nothing in it is copied
from a store, and a test fails if a real handle or product name enters it.

## Conformance and scale

`web/test/fixtures/issue-trees/orchard.json` is written by the issue
mirror's own code from an invented tree, and `issue-tree-ebac.test.ts` reads
it. `parity/order-issues-scale.spec.ts`
measures a 500 issue, 5 level, 40 root forest in desktop Chromium (first row,
all rows, follow cost, heap); `bench/budgets.json` covers figchat only.

## Waiting on

- a gh-cache critic running where the order gateway reads, so the roots and
  issue forms exist; then `ROOTS_FORMS` names its repos;
- the mirror's shape (roots form, `praxis.parent_form`, `children[].form`)
  and the read grant for the order gateways.
