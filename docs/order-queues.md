# order queues

Read-only. The order page opens on the asks board (`docs/order-asks.md`); the
issues trees are at `#/issues` (`docs/order-issues.md`), and a work order opens
in a sheet over the board. It reads through figaro-forms' `AriaClient` over the
same gateway door figaro web uses, and holds no store of its own: `treeAtom`
gives the arias and every named form, `boundFormAtom` gives `@topology`, each
role form and each queue form, and everything else is derived from them. It
changes when the forms change. Prod order's Command map is the static
`assets/ordine/` page, not this one.

## Which forms it reads

One function, `enumerateForms` in `enumerate.ts`, says which form ids the page
reads: the live rows of `@arias` of kind `form`. figaro 0.96.0 nests every named
form there, role forms and queue forms alike, so `@arias` is the only listing.
A row is `{id, state: "form", kind: "form", name, target, active_at}`; a queue
form or a vacant seat carries no `target`. The page reads each form by the id
the row names (a short id is read as the long one the tree knows, and a short id
resolves only among forms the caller may read, so rows carry full ids). A form
`@arias` lists and nobody can read is named on the board.

## Chartered forms

A role form is chartered when it carries a `chartered` object: `seat`
(king, strategist, knight, lead, inspector, edge), `regiment`, `reports-to`
(the parent seat's form id), `root` (the central command's form id),
`central-command`, `succession-abdication`, `succession-ttl`, `studies` (the
queue forms it claims from) and, on the Inspector, `reviewer-max-children`. The fan-out limits are `system.fanout.min_children`,
`max_children` and `quota`. A queue form carries `name`, `queue-contract` and
`chartered` `{kind: "queue-form", root, under}`, with the `queue.*` entries on
it.

## Entries

`#/<central>/<queue form>/<entry>` opens one work order in a `Sheet` over the
asks board: every contract field, the keys the contract does not name, the
amendments, and the `body` blob as a link only (the page never fetches it).
Links and the body are anchors only when they are http or https; anything else
is text. All values reach the page as text. An entry that has left the live
queue says so, and a form that is not a queue form of that central command is
never read. An ask's "queue" link on the board is the way in. Without a central
command in the address the page picks the chartered `central-command` that most
roles name as their `root`.

## Source and build

`web/src/order/`: `queue.ts`, `roles.ts`, `charter.ts`, `enumerate.ts` and
`derive.ts` (the reads and the view as functions of plain values) are pure;
`state.ts` holds the atoms; `board-page.tsx`, `issues-app.tsx`,
`entry-sheet.tsx`, `rows.tsx` and `app.tsx` are the page; `order.css` is the
skin (registro tokens and fontpack faces).
`web/order/index.html` is the entry; `web/vite.order.config.ts` builds it.

```sh
cd web
npm run build:order    # web/dist-order: index.html and assets/
ORDER_DOOR=http://127.0.0.1:8099 npx vite -c vite.order.config.ts   # dev server, /rpc proxied
```

The output is `index.html` plus hashed files under `assets/`, with no inline
script or style and no `data:` fonts, so the kdev CSP holds. Serve the directory
as the host's root. The page dials `rpc` relative to itself (`wss://<host>/rpc`
for a page at `/`), so the host needs that route to the gateway, with the edge
adding `X-Figaro-Edge` and refusing service principals, as for figaro web's
`/chat/rpc`.

## Tests

`test/order-queue.test.ts`, `test/order-roles.test.ts`,
`test/order-charter.test.ts` and `test/order-enumerate.test.ts` pin the pure
code; `test/order-app.test.tsx` pins the page and `test/order-door.test.ts` the
fake door's role forms and `@topology`. `parity/order-asks.spec.ts` drives the
built page in a real browser against the fake door (`examples/aria-mock.js` with
`roles` and `topology`) under the kdev CSP. The fixture,
`test/fixtures/order-queues.json`, is invented data in the shape of the
contract.
