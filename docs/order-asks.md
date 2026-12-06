# The asks board

`#/asks` on the order page lists every open decision waiting on the boss, oldest first.

## Sources

Read live through the page's door, from the forms the page already reads (every role form and queue form in the roster):

- `comms.pending.<key>` on any role form. A plain string is the ask's text. An object `{text, at, seat}` is read too, and its `at` gives the exact age.
- `queue.<id>` entries on queue forms with `attention` set to the boss and a state other than done or cancelled.

## What a row shows

- Age, large, coloured by how long it has waited: under 12 hours, under 2 days, under a week, older. A `~` means the age was read from a date in the text (`11-24 22:xx`, an ISO stamp; the earliest one counts); `?` means the text names no date. Queue entries age from `state_at`.
- Title: the entry's title, or the pending key in words.
- The ask: `blocked_on`, else the first sentence of the text.
- Who asks: the claimant's role, else the owner, else the requester; for a pending item, its form's role.
- Opened (tap, or `#/asks/<id>`): the full context (`detail`, else the latest amendment, else the pending text), keel links, where it lives, and the answer buttons.

## Keel links

Taken from the entry's `repo`, `branch`, `commits`, `links` and `body`, and from the text: URLs, captains-log paths (`2026/11/24/x.md`), branches (`lane/`, `feat/`, `fix/`, `prep/` and the like) and short or full shas. A branch or sha links to the repo named before it in the same sentence, else the repo the entry or pending key names; with no repo it is shown unlinked.

## Answers (not wired)

The buttons are drawn disabled: the page's gateway principal may read forms but not write them. Proposed shape, for agreement before any grant:

- One form, `@asks-answers`, the only one the order gateway principals may write, and only under `answers.`.
- `answers.<form>.<pending|queue>.<key>` = `{choice: "yes" | "no" | "later" | "other", note, at, ask_sha256, by}`. `ask_sha256` hashes the ask's text as shown, so an answer to text that has since changed is caught.
- The King studies the form and folds each answer: a pending item into `comms.decisions.<key>` and out of `comms.pending`; a queue entry as an amendment with `attention` back to `owner`. He then removes the answer key.
