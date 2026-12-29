# The asks board

`#/asks` on the order page lists every open decision waiting on the boss, oldest first.

## Sources

Read live through the page's endpoint, from the forms the page already reads (every role form and queue form in the roster):

- `comms.pending.<key>` on any role form. A plain string is the ask's text. An object `{text, at, seat}` is read too, and its `at` gives the exact age.
- `queue.<id>` entries on queue forms with `attention` set to the boss and a state other than done or cancelled.

## What a row shows

- Age, large, coloured by how long it has waited: under 12 hours, under 2 days, under a week, older. A `~` means the age was read from a date in the text (`11-24 22:xx`, an ISO stamp; the earliest one counts); `?` means the text names no date. A date after `by`, `before`, `until`, `due`, `ends` and the like is a deadline and is skipped, as is a short date followed by a unit (`10-12 days`) or more than a day ahead. A short date more than 300 days ahead, or after `asked`, `since`, `filed` and the like, is read as last year. Queue entries age from `state_at`.
- Title: the entry's title, or the pending key in words.
- The ask: `blocked_on`, else the first sentence of the text.
- Who asks: the role the asking form holds (its `role-name`, `name` or `title`) and its short form id, read from the form itself; the form id alone when it names no role. A form not in the roster is marked unverified. A pending item's `seat`, or a queue entry's claimant, owner or requester, is free text anyone with the form can write: it shows only as a quoted claim (`says "…"`) beside the form, never in its place.
- Opened (tap, or `#/asks/<id>`): the full context (`detail`, else the latest amendment, else the pending text), keel links, where it lives, and the answer buttons.

The board names any form it cannot read (refused or gone): its asks are missing, not answered. An address naming an ask that is no longer open says so once every form has loaded. With every form read and no ask, the board says nothing waits. The derivation is tested in `web/test/order-board.test.ts`, the answers in `web/test/order-answers.test.ts`.

## Keel links

Taken from the entry's `repo`, `branch`, `commits`, `links` and `body`, and from the text: URLs, captains-log paths (`2026/11/24/x.md`), branches (`lane/`, `feat/`, `fix/`, `prep/` and the like) and short or full shas. A branch or sha links to the repo named before it in the same sentence, else the repo the entry or pending key names; with no repo it is shown unlinked.

Only the first 8192 characters of an ask's text are read for links, dates and the ask line, and an ask keeps at most 12 links; the opened ask still shows the whole text. Links are worked out once per text: the minute tick and changes to other asks reuse them.

## Answers

An opened ask has a note field and four buttons: Yes, No, Later, Other (Other needs a note). A tap writes one key on one form, retained by its name `@asks-answers` (`ANSWERS_FORM` in `web/src/order/answers.ts`; the daemon resolves the name to the form's id), through the figaro-forms `FormsClient`: retain the form, wait for it to load, set the path, release. Nothing else is written, and no other form is touched.

- Path: `answers.<form>.<kind>.<key>`, kind `pending` or `queue`. `<form>` is the asking form's id without `@`; `<form>` and `<key>` are encoded so no segment holds a dot or any other path syntax: `A-Z a-z 0-9 _ -` stay as they are, every other character becomes `~` and two upper-case hex digits per UTF-8 byte (`zanni.pick` is `zanni~2Epick`, `~` is `~7E`).
- Value: `{choice: "yes" | "no" | "later" | "other", note, at, ask_sha256, by: "boss"}`; `at` is RFC 3339 UTC. `ask_sha256` pins the answer to the ask's text as stored, below.

What the opened ask says:

- Writing: the set is in flight. The buttons wait.
- Written: the daemon applied it and the form holds it.
- Refused: the gateway's or daemon's reason. Nothing was written; the page stays usable and the write is not retried until the next tap.
- Unknown: the set had no reply in 15 seconds. The answer may or may not land (the forms replica still holds the edit and sends it when the connection comes back; the page itself does not retry). The buttons wait; "Check the form" re-reads what the daemon has confirmed on `@asks-answers`: if it holds this answer, it is written; if not and nothing is left unsent, the ask is open to answer again; if the page still holds it unsent, it stays unknown.
- Answered, waiting for the King to fold: the answer key is on the form and its hash matches the ask.
- Stale: the answer's hash no longer matches the ask's text; answer again.

If `@asks-answers` itself cannot be read, or its name does not bind (no form carries it, or two do), the opened ask says so with the reason and the four answer buttons stay disabled until the form can be read again. A refused write is not that: the buttons stay live and the ask says the write was refused.

The row's meta line carries the same mark (answered, stale answer, refused, unknown). A tap on an answered ask overwrites the answer.

## The pin

`ask_sha256` is the SHA-256 hex of the UTF-8 bytes of compact JSON `[form, kind, key, stored]`, recomputable from the asking form alone:

- `form`: the asking form's id with `@` (the decoded `<form>` segment of the answer path, `@` in front).
- `kind`, `key`: as in the path, decoded.
- `stored`: for `pending`, the item as stored: the string, or its `text` when it is an object. For `queue`, the pair `[blocked_on, detail]` of the entry, each the stored string or `""`.

Nothing derived is in it: not the first sentence, title, seat, links or the amendment the page falls back to for context. Compact JSON is what `JSON.stringify` writes: no spaces, non-ASCII as raw UTF-8, only `"`, `\` and control characters escaped. `jq -cj` and Python `json.dumps(v, ensure_ascii=False, separators=(",", ":"))` give the same bytes; Go's `json.Marshal` does not (it escapes `<`, `>`, `&`, U+2028 and U+2029).

Vector: `["@c0de0101","queue","c0de-seam",["Go on lanes L1-L3.","Design closed. Build on zanni lane/c0de-seam deadbeef7."]]` hashes to `73a9a4a717257b302aaafef6c7ab42842d0f85b5003745eddc24a0102e9ca76b`.

```sh
printf '%s' '["@c0de0001","pending","widget-keys","Rotate the keys."]' | jq -cj . | sha256sum
```

## Folding

Verify before fold: for each answer, the King reads the asking form, rebuilds `[form, kind, key, stored]` from it, hashes it and compares with `ask_sha256`. If they differ, or the ask is gone, the answer is stale: he does not fold it, and leaves it for the boss to answer again (the page shows it as stale). Only a matching answer is folded.

The King studies the form and folds each matching answer: a pending item into `comms.decisions.<key>` and out of `comms.pending`; a queue entry as an amendment with `attention` back to `owner`. He then removes the answer key, and the ask leaves the board with it.

Grant: today the gateway role holds `set:*`, so the write passes, and it is broader than this page needs. The narrow grant (this form, under `answers.` only) comes with the gateway's per-route templates.
