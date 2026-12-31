---
name: figchat
description: figaro web, the React and Jotai client for the figaro-forms aria stream, shipped as packages.figchat-shell. Read before changing its routes, atoms, the speech path, the audio session, the bundle layout, or before binding it to an endpoint.
---

# figaro web (figchat)

The web chat for figaro. It attends one aria at a time over an endpoint that speaks
the `figaro-forms/aria` contract (JSON-RPC over WebSocket), draws it in nodi's
DOM shape, and lets its user send, steer, stop, fork and listen. It has no dictation
button: the keyboard dictates. The whole path from build to edge to gateway, and
hosting the client elsewhere: [fig-web-architecture.md](fig-web-architecture.md).

The visible title is "figaro web". Identifiers (`packages.figchat-shell`,
`bin/figchat-bundle`, `test/figchat.test.*`) keep the old name.

zanni's rule "no framework and no runtime" yields for figaro web only, by
the owner's order. The zanni components stay framework-free; figaro web wraps them.
`nodi`'s pure functions (`model`, `blocks`, `stream`, `spans`, `reveal`, `metricsLine`)
and `voce`, the player, are imported from `assets/`; React draws the DOM that
`nodi.css` and `voce.css` style, so those sheets apply unchanged.

## Source and build

The app's code lives in `packages/react/src/jotai`: `lib` (pure code and
tests' subjects), `state` (Jotai atoms), `components`; the state-free parts are
in `packages/react/src`. `web/src` holds `main.tsx`, `app.tsx`, `styles` and the
order app. React 19, Jotai 3, TypeScript,
Vite, Vitest. `figaro-forms` comes as a vendored npm tarball in `web/vendor`,
pinned by `package-lock.json`; `bin/figchat-vendor-forms TAG` replaces it
(`nix build <figaro-forms on keel>?ref=refs/tags/TAG#tarball`) and writes
`vendor/SOURCE.json`. nodi, voce and `assets/figchat/speech.js` are UMD files;
a small Vite transform in `vite.config.ts` turns them into default exports.

`packages.figchat-shell` is `buildNpmPackage`: tsc, `vite build`, Vitest, then
`bin/figchat-bundle` flattens `dist` into the layout the edge serves. The build
is deterministic (`nix build --rebuild` gives the same `SHA256SUMS`).

`npm run dev` in `web/` serves the app with Vite; `/rpc`, `/audio` and `/stt`
proxy to `FIGCHAT_ENDPOINT` (default `http://127.0.0.1:8099`, run
`node test/figchat-server.js <bundle>` for a mock endpoint that prints its port).

## Deploy contract

A flat directory: `index.html` served at `/chat/`, every other file under
`/chat/assets/`, and `notify-worker.js` also at `/chat/notify-worker.js`. The page dials `rpc`, `audio`, `stt` and `attach` relative to itself,
so behind the edge they reach `/chat/rpc`, `/chat/audio`, `/chat/stt` and
`/chat/attach` (`lib/figchat-routes.nix` strips `/chat`; `attach` needs the edge
route for the gateway's `POST /attach`, figaro-forms 0.11.1 and later). Same origin only, no inline script or
style: `bin/figchat-bundle` refuses an `index.html` that has one, and the edge
CSP would block it. `THIRD-PARTY.txt` carries the notices and the upstream map.

## Home screen

The page installs to an iPhone home screen and opens standalone.

### Page head

`index.html` carries `apple-mobile-web-app-capable`, `mobile-web-app-capable`,
the home screen title (`figaro`) and a 180 px opaque `apple-touch-icon`.
`web/vite.manifest.ts` emits the manifest, its three icons (192, 512 and a 512
maskable) and the launch images as hashed assets, and writes the manifest link,
`theme-color` and the launch image links into the built page. The manifest's two
colours and `theme-color` are `--stage` from `gesso.css`, the composer's colour.

### Status bar

The page sets no `apple-mobile-web-app-status-bar-style`. On iOS 26 a
`black-translucent` app is frosted under the status bar whatever the page
paints, and launched upright it starts a status bar short, leaving an empty band
at the bottom (WebKit bugs 301108 and 317153). Without the style the page starts
below the status bar, and iOS fills the bar with the colour of the fixed or
sticky box under its top centre, 4 px down, with pointer-events ignored. That
box is `.fw-status`: `position: fixed` at the top, full width, opaque, in the
composer's colour, no backdrop filter (rexdotsh/ios-pwa-top-blur rules 3 to 8,
device-checked on iOS 27). Nothing else fixed may sit over that point: the
drawer's veil leaves the page while the drawer is shut.

iOS reads the style when the app is added. An app added while the page still set
`black-translucent`, and some iOS 27 installs without it, run under the status
bar: `env(safe-area-inset-top)` is the bar's height and the frost reaches about
105 px down whatever the page paints. In a home screen app with a top inset the
bar's padding adds `--top-clear` to the inset, and the full drawer stops at the
same line (`--zr-top`), on a touch screen never closer to the top than its
knob's reach (`--zr-pit-top`); with a bottom inset the composer adds `--bottom-clear`
to its padding over the home indicator. Without an inset, and in a browser tab,
neither applies. Both are set on `.fw` in `web/src/styles/app.css`; one line
each retunes them.

The numbers (chrome-half, 12-12). The v0.45.0 look the boss was used to put the
status row's text at the inset plus 6 px (59 + 6 = 65 on a 393x852 iPhone) and,
with its launch one status bar short, the input 79 px above the screen's
bottom. For Liquid Glass, iphone-ui moved both down: 44 px above the row (the
frost clearance, `--fw-band`) and one status bar below the input (the shell now
reaches the bottom; the launch gap is the top inset, 59 px): the row's text at
109, the input 20 px above the bottom. The boss asked for half of each move:
`--top-clear` is half the 44 px band (22 px) and `--bottom-clear` half the
launch gap (`env(safe-area-inset-top) / 2`, 29.5 px): the text at 87, the input
49.5 px above the bottom. The row starts inside the frost's tail (about 105 px
reach under black-translucent).

### Icon

iOS masks the icon to its own rounded square and a page cannot change the mask,
so the icon is a bust that stands on its lower edge: the 26 px head from
`assets/parla` with its paper backdrop cut away, the gaps in the hair closed and
a gold line around it, on the page's two-colour dither. One head pixel is a
whole number of icon pixels. Colours are the tokens in `gesso.css`. The 180, 192
and 512 px icons are opaque (iOS paints a transparent icon black); the maskable
one keeps everything but its ground inside the middle 80% circle, so there the
line goes all the way round, as on the launch images.

`bin/figchat-icons --out web/icons` draws the icons and the launch images.

### Launch images

Safari builds no launch screen from the manifest's `background_color` and icon
(MDN lists no support, and iOS 26 notes say the same; not yet seen on a phone).
It takes a `<link rel="apple-touch-startup-image">` whose media query names the
screen's width, height and pixel ratio exactly. `web/icons/splash.json` lists
the portrait screens of the iPhones iOS 26 runs on; `bin/figchat-icons` draws
one image for each, the page's ground in its dither with the icon's bust
at the centre, so opening the app does not flash another ground. Landscape
launches and iPads get iOS's own screen.

### What needs a reinstall

iOS reads the status bar style, the icon and the launch images when the app is
added to the home screen. A change to any of them shows only after the app is
removed and added again.

### Manifest and the edge

The manifest's `start_url` and `scope` are the absolute path the shell is served
at, `/chat/` unless `FIGCHAT_BASE` says otherwise at build time (prod and dev
both serve `/chat/`). The link says `crossorigin="use-credentials"`: a manifest
is fetched without cookies unless it does, and the edge signs people in before
it serves anything under `/chat/`. The edge needs `manifest-src 'self'` in the
page policy (`lib/figchat-routes.nix` has it) and should answer a `.webmanifest`
under `/chat/assets/` as `application/manifest+json`; Caddy's mime table has no
entry for the extension.

### Safe areas and the window

`.fw-status` keeps clear of the top inset (above), the composer and the
drawer's last row keep clear of the bottom inset, the drawer's full stop sits
under the top inset and the band, and in landscape the edges keep clear of the
notch.

A home screen app drawn under the status bar can launch with a window one
status bar short: `innerHeight`, `dvh` and the visual viewport read the screen
less the inset while `lvh` is the screen, and the strip below shows the page's
ground (WebKit 301108; measured on iOS 27.0.1 by
Doogiemuc/pwa-header-and-footer-iOS-2026). There the page's resting height,
`--zr-full`, is `lvh`; elsewhere it is `dvh`, since without the inset `lvh`
counts the status bar too (WebKit 316008). The body, the shell and the drawer
size by it, and `viewportHeight()` reads it through a hidden probe.

The keyboard: the shell follows the visual viewport (`--zr-vv-h`, `--zr-vv-top`)
and pads its bottom by what the keyboard covers (`--zr-kb`). A home screen app
may shrink the whole window with the keyboard instead, so the keyboard also
counts as open while a field has focus and the visual viewport is at least
`KEYBOARD_MIN` short of the height before the focus; the composer then drops the
home indicator's padding. If iOS scrolled the document to reveal the field, it
is put back at the top before the shell is pinned (a band the keyboard's height
between composer and keyboard otherwise, MashellHan/mymausbot 1542).
The drawer is lifted over the keyboard by its transform and not by its `bottom`:
at full height the two changes cancel and it stands still, at half it glides, and
at rest (`data-rest`) it follows the keyboard at once.

Nothing drags the window against the browser chrome: the document never scrolls
(`html` hidden, `body` fixed, both `overscroll-behavior: none`), and the
transcript's scroller scrolls by itself and keeps its pulls (`contain`).

`test/standalone.test.py` checks the insets with Chromium's safe area override,
and an app drawn under the status bar by applying the page's home screen rules;
in both engines it runs the vendored top edge check and wants `.fw-status` in
the composer's colour, reads the overscroll values, and checks the scroller
still moves. `test/ios-composer.test.py` covers the keyboard, including a window
that shrinks with it.

### Diagnostics

`?diag` on the page's URL opens a panel over the app with what a phone needs to
say about its viewport: iOS version from the user agent, standalone and display
mode, screen, window and visual viewport sizes, scroll, the four safe area
insets, `vh`, `svh`, `lvh` and `dvh`, the shell's viewport variables, the
keyboard state and focus, the rects of the shell, the status bar, the composer
and the drawer, the status bar meta, the last six viewport changes, and the top
edge check: the box WebKit would take under the status bar's hit point, by the
rules of rexdotsh/ios-pwa-top-blur, whose checker is vendored in
`web/vendor/ios-pwa-top-blur`. One screenshot carries all of it.

The panel stays on through reloads and relaunches (`localStorage` `fw.diag`);
`?diag=0` or its own button turns it off. An installed app has its own storage
and may open at the manifest's `start_url` without the query, so five taps on
the status bar within two seconds toggle it too. The panel's code loads only
when it opens.

## Pictures

The daemon keeps the pictures of a message and of a `read`, and says only
`[image: image/png]` in front of the words, or `[Image: name (image/png, size)]` as the
tool's output. `packages/react/src/pictures.tsx` turns those into thumbnails, and asks
the gateway for the bytes: `picture/<aria>/<lt>/<n>?call=&size=`, `lt` being the
message's logical time from the wire and `n` counting its pictures (`data-picture` on
`#app` names the base). His stand above his words, those
a figaro read under its work, with the file's name. A row of thumbnails has one fixed height, so a picture that
comes late moves no line; one that is not there says Picture. A tap loads
`picture-viewer.tsx`: pinch, wheel, double tap, swipe aside for the next one of the
message, swipe down, Esc, Back or Close to leave, Save. A link to a picture on the
host's own file site (`data-file`) stands with its thumbnail under it, asked at
`file/<path>`; when that is not there the link stays alone. A path or a foreign link in
a figaro's words is never fetched. `test/pictures.test.py` runs it in both engines.

## The list, the settings, and the chat's own menu

The drawer is the list of chats (`components/chat-panel.tsx`): New chat and Find, then the
chats of `@recent` under Today, Yesterday and Earlier (`lib/chat-days.ts`; who works now
counts as today), `N older` where the feed was cut, and at the foot Order, Tree and the
settings. While the drawer is open no row changes its place: words and marks are fresh, a
new chat shows at the next opening. The column of a wide screen holds its rows
the same way, and sorts itself anew when the mouse leaves it, at a press or a key
outside it, and when the page comes back into view. While Find is in use the drawer's
foot is away. A tap or Enter on the knob opens the drawer whole; half comes by a
pull or by the arrows.

The line with the gear at its foot opens the settings (`components/settings.tsx`), one
line for each group with how it stands, opened by a tap: Notifications, Voice, Looks,
New chats, This device. The host gives what only it knows through `bootAtom`: `notify`,
`look` and `signOut` (`data-signout` on `#app`, the address of the sign-out page).
The look (`fw.look`: a theme and dark, light or as the device) and the outfit for new
chats (`fw.new.outfit`) are kept on the device; `?theme=` and `?scheme=` win over them
for one load. An unkept look is registro, dark.

A tap on the chat's name in the status bar opens what belongs to this chat
(`components/chat-menu.tsx`): the forks, Read aloud, Hands-free, Queue, Model, Outfit, State
(with context, tokens and cache) and its place in Order. Its deeds are in
`components/controls.ts`.

## Notifications

The Notifications line of the settings opens `web/src/notify/view.tsx`, loaded only then;
`says.tsx` reads how it stands (`Rings here, quiet from 23:00`) when the settings open.
`data-notify` on `#app` names the server's base (`notify/`, so `/chat/notify/`);
a host without the attribute has no such line. The first opening of the drawer asks that
address once in a page's life (`here.ts`): a 200 is remembered on the device, a 404
forgets it, anything else leaves it as it was. The line stands or not from the next
opening of the settings on: nothing moves in them while they are open. fig's
start asks nothing, no worker is registered, and the device's own question comes only from Turn on.
`calls.ts` is the server's half as the page knows it, `phone.ts` the browser's.
The page gets the public key and the devices' names, never a subscription back;
it knows its own device by the first 16 hex of SHA-256 of its endpoint.

A push is Apple's declarative JSON (`web_push: 8030`, `notification` with
`title`, `body`, `tag`, `navigate`). There are two ways to receive it:

- A browser with `window.pushManager` (Safari and home screen apps from iOS 18.4)
  subscribes there, and no service worker is installed: iOS draws the
  notification and opens `navigate` by itself.
- Elsewhere the page registers `web/worker/notify-worker.js`, served at
  `/chat/notify-worker.js`, scope `/chat/`. It handles push and tap and nothing
  else: no `fetch`, no cache, so it never stands between a reader and a new fig.
  `away: [tag]` in a push closes those notifications. A tap tells an open page
  its address, and the page moves there without a load; a page that does not answer
  within 0.7 s is navigated, and without a page one is opened, at an address under
  the worker's scope or on another site of the same domain; any other address opens fig. A push that `stands_out`
  stays until it is touched. No notification carries a button.

What a tap opens (`web/src/tap.ts`):

| push | address |
|---|---|
| one record | `?tap=<n>&open=<id>@<form>&word=<comment>#/order/local/all/<id>/focus/open/<comment>` |
| several | `?tap=<n>&open=<id>@<form>,...#/order/asked/<id>,...` |
| a figaro without a record | `?tap=<n>&aria=<id>` |

`tap` is new for each push: the address differs before the #, so the iPhone loads it
even while fig is open, and the edge's log has a line for it. `open`, `word` and `aria`
say the same as the #, for a sign-in on the way drops the #; a # that is there wins, but not over `aria`, for only the page knows
the name of its store.
All four leave the address once the page is live, the rest of the query stays. The
form's id is kept for the session (`fw.homes`): a record no index lists any more (closed
seven days ago, or its owner has no index) is read from its form, along the signpost
if it moved. If that fails too, Order says why, never the bare tree. `word` is the
comment the record opens at. An opened record leads to the chat of who asked, and of who
holds that seat now.

A sign-in on the way can also be lost whole: a phone broke off its last step, and the
page that was open had never heard of the address. So the edge leaves the query of a
tap on the device with its first answer, as the cookie `fig-tap` (path `/chat/`, ten
minutes). A page that starts without a tap, or is live again, opens it and takes the
cookie away, of two open pages the one in sight; a page that finds itself signed out goes to the address again by itself,
once for each tap.

A load costs what lives only in the page: a voice that reads stops, and an edit of a
form's field that was not saved is gone. The draft of a chat, the chat he was in and its
place, the first message of a new chat (`fw.new.draft`), a half written answer (`zr.draft.<id>`) and a half written comment on a record
(`comedia.acts`) stand. `test/tap.test.py` walks all of this in both engines.

The worker's update: the browser compares the file, byte for byte, on a load of
the page and on a push after a day; the new one takes over at once
(`skipWaiting`, `claim`). Its removal: switching this device off in the list
unsubscribes and unregisters it. Sign out in the settings takes this device off
first; a session that runs out silences nothing. To remove it from every device, serve
`web/worker/gone.js` under the worker's name: it replaces the old one and
unregisters itself. A 404 does not remove a worker. `test/notify.test.py` does all
three. What it can not do: a real push service, and WebKit's own notifications.

## Routes

`#/` the aria list, `#/<store>/<aria>` an aria, `#/<store>/<aria>:<turn>` an
aria scrolled to a turn (older pages are read until the turn is held, at most
60 pages). A store names a client wired in `main.tsx` from `data-store`.
Under 900 px the list of chats is the drawer; from 900 px, and 500 px high, it is a
column that stays beside the chat (`besideAtom`, decided anew only when the width
changes, so a keyboard does not take it away), and the drawer is only the composer
until a view opens over the chat. Order has the whole width. Moving between the
two at that width runs a same-document View Transition where it exists.

## Atoms

figaro-forms (`figaro-forms/aria/jotai`): `ariaAtom`, `ariaPhaseAtom`,
`ariaConnectionAtom`, `ariaRosterAtom(client, {limit})` (read
`{rows, next, refused, loading, error}`, write `"more"` or `"refresh"`;
refetched when the connection reopens).

`packages/react/src/jotai/state`: `bootAtom` (stores, endpoint paths), `routeAtom`/`goAtom`,
`clientAtom`, `attendedAtom`; `rosterAtom`; per aria and
memoised by client: `turnsAtom` (nodi's model, turns reused while unchanged),
`runningAtom`, `workAtom` (verb and start of the open turn), `noteAtom`;
`linkAtom` (the attended aria's phase, else the connection); `composerAtom`
and `draftAtom` per aria; `voiceAtom`, `handsFreeAtom`,
`speakingAtom`; `pitViewAtom` and the pit state atoms. Players are imperative and live in `VoiceHub`,
not in atoms.

## What the app does

- State: the bound form as the same Tree; a tap or `c` on a value opens the
  field editor Order uses too (`form-fields.tsx`), and Set a key adds one, whose
  name may be a path with dots. An edit over a newer value is refused and shown.
  The daemon refuses `system.*`, `runtime.*`, `name` and `role-name`, and the
  pit shows its reason.
- List: the topology Tree, the pager's `l` (`:ls`) and not `figaro ls`: the
  node's row (its id, the keys of its @troupe entry, ● when it is this node),
  `arias (N)`, then one row per figaro by `recency` descending, forks nested
  under their parent. Figaros only: a role is no row, its figaros rise to the
  nearest figaro above it. A row reads handle, `(N)` its forks (none at zero),
  the `role` key, the mantra in quotes, and ● on the attended aria; the cursor
  row adds `Enter attend · x kill`. Indentation and the disclosure caret are DOM
  and CSS, no guide characters. Open on arrival: the node, `arias`, the attended
  aria's chain and the aria itself. The tree is the pit's Tree view. j k l h gg G Enter as the pager;
  `/` finds as the pager's `/` (Enter keeps the hit, Esc returns); `^n ^p` and
  the arrows step the hits; `a` attends the cursor row; `q` closes the pit and
  `F` toggles half and full; `x` says "press x again to kill <handle>" and a
  second `x` asks the endpoint, which the delegated gateway refuses, and the
  refusal is shown; `X` kills at once, as the pager's does. A bare root creates an aria and attends it with the pit on the Tree.
- Order: a button at the drawer's foot, with the number of questions that wait, opens the
  page of `docs/order-trees.md` inside fig at `#/order`, on fig's own connection
  and loaded only then (`web/src/order-place.tsx`). The sign at the right of the
  status bar shows the attended figaro's place in it, `Open its chat` in the pane
  leads back. No store may be called `order`.
- Forks: after one the alternative is attended (`#/<store>/<alt>`, no turn), the
  transcript is the alternative's own history followed to its end, the status bar
  names it by handle and mantra, and there is no banner and no fork glyph there.
  The fork's first own turn alone wears `⑂ <parent handle>` in its head (the turn
  whose opening message carries `forked_from`, the wire field, not a form key);
  a tail fork has none until its first prompt. A fork at turn N keeps turns 1 to N-1.
- Tool rows: the header wears the node's `label` (else the tool's name) and the
  value of its `head_arg` (else the daemon's summary). A `body_arg` names the
  argument drawn in place of the output (and is left out of Arguments), and
  `diff` colours added, removed, hunk and file lines of whatever is drawn. All
  four are stamped by the daemon (figaro 0.82.0), so the web keeps no table of
  tools for them. The vendored figaro-forms is 1c7a9a4 (lane/ir-gaps).
- Form deltas: a turn whose form changed wears `Δ` in its head, after the fork
  mark, as the pager's gutter does. It opens a table of one row per key, the
  bound form first and unprefixed, other forms dotted onto their id, keys
  sorted: `key  old -> new`, `∅` for a side that is absent, `""` for the empty
  string, `⊘ <form>` for a deleted form. A value is one line (its first, then
  `…`), control characters stripped; the key column is the widest key up to
  28 characters, each value keeps at least 6 and ends in `…` when squeezed, and
  the whole row is its title. A row opens to its old and new value whole (JSON
  indented). A fork's own first turn does not list `forked_from` or `aria_id`.
  A node's deltas follow the turn's in the same table. The spec is in the
  captains-log (figchat-deltas-spec.md).
- Attend: the stream reads backward from the end in byte-budget pages and
  follows live. Following lets go when the reader scrolls up and a Latest pill
  says new content landed below. A finger resting on the transcript holds the
  view still while a reply grows; if it lifts without reading up, the view
  catches up with the end. Earlier turns page in above without moving
  what is on screen. A reconnect that missed more than four pages reads the
  tail instead of the pages between (`TailClient`), and the view releases the
  turns more than 24 above the mounted window, 24 at a time; what was released
  comes back through Earlier turns. Nothing below the reader is released, and a
  release above a reader following the end does not stop the following. When a
  reconnect jumped, a reader inside the newest turns stays where they are and a
  reader whose place lay above them is taken to the end, since that place is gone.
- Storms: five sockets dying young, or five dials in a row that never open (a
  lapsed session's upgrade is redirected to sign in), make figaro-forms ask the
  session, and ask again after every five more young deaths or failed dials: a
  credentialed GET of the page itself with the redirect kept (figaro-forms
  `sessionProbe`). The page's connections share one probe, so a question asked
  in a storm and its answer serve every connection for five seconds. Any
  redirect, a 401 or a 403 shows Signed out, which swaps the composer for Reload
  (a load through the sign-in, back to the same place), so the page's URL must answer a signed-in session without a
  redirect. Anything else reads Reconnecting: a quiet word in the status bar,
  the composer and its draft untouched, and the open turn read again when a
  socket holds.
- Composer: Enter sends, Shift+Enter breaks the line, never during IME
  composition, never on a coarse pointer. While a turn runs the composer gains
  one 40px line (glyph, what is running, elapsed time, Stop, Stop all) and the
  send pill steers. The row is attach, input and the command and send pair
  (✎, ↳ while running), the pills round and 36px; when the draft outgrows the
  row the input takes the full width and the pills sit under it, and the change
  glides on transform alone (reduced motion snaps). Glyphs from figaro-forms by
  name. Every pill acts: attach opens the file picker, command toggles command mode, send sends. The attach glyph will be `attach` (📎︎), keyed by name, not by character.
  Every glyph in a pill, a pit row or a message button is centred by its ink,
  not its advance box (`Glyph`, `ink.tsx`): VT323 and the fallback faces sit on
  different baselines, so the glyph is drawn once on a canvas, its ink box read
  back, and the offset held as a zero-length animation of `translate`, which the CSP
  allows where a style attribute or an inserted rule is refused. The play button under a reply is 44px with a 36px glyph. Errors take that same line. A draft is kept
  per aria in localStorage, saved 400ms after typing, cleared on send.
- Fork sits in the aria header; Fork here and Play in each turn's action bar
  (on hover or focus with a fine pointer, always on the last turn and on touch).
- Adjacent thinking and tool nodes fold into one work group titled by what
  happened in it ("Explored 3 files, ran 1 command").
- A reply has Play right under it, no sheet and no scrim, the same as the
  turn's own. Your message has none. While hands-free is live it is hidden
  and the turn's own Play is disabled.

## Hands-free

Hands-free streams the microphone to the gateway, which listens,
decides when a message is complete and sends it to the figaro itself; the page
never sends a hands-free message. The wire is `/stt/handsfree` (at the edge
`/chat/stt/handsfree`), contract in the captains-log
`2026/12/12/handsfree-wire-contract.md`: 40 ms frames of 16 kHz mono s16le
up (`speech/capture.ts`, the AudioWorklet `assets/figchat/pcm-worklet.js`), and
down `ready` (the figaro's stop rule), `stop`, `partial` (the whole pending
text of message N), `sent`, `done` and `error`. `lib/handsfree.ts` is the
client; `state/hands-free.ts` holds its snapshot.

The menu at the chat's name has a Hands-free row only for a figaro whose gateway offers
hands-free, on a positive signal, or while a session runs. Otherwise the row is absent,
not greyed. An offer that arrives while the menu is open shows at the next opening.

The composer above the list changes height when a session starts or ends, with
the words heard, and with attachments. The list hangs where it was when the
drawer opened, so a second tap in one spot never opens another chat. A taller
composer covers the top of the list and takes the taps there; what it covers
comes back when the composer shrinks, or when the drawer opens again. Opened
under a very tall composer, the list hangs no lower than 55% of the drawer, so
it has room when the composer shrinks; what is covered from the start comes back
at full height. The place is measured again when the window changes size and
when the keyboard comes. When the keyboard goes the list stays, since a tap on a
row is what sends it away, and the composer covers its head. The views and the
search results follow the composer. Going Back from a view, and the end of a
search, measure the place again, this time at the composer's full height, so the
list does not jump under the finger; after a session's start the rows come back
lower. If a very tall composer shrinks after that, little of the list shows
until the drawer is pulled to full height or opens again.

The page opens `/audio/<aria>?follow=say` and reads its `ready`: a `handsfree` field
decides. Without one (`input: true` alone says nothing about
hands-free), it opens `/stt/handsfree?...&reply_stream=probe`: a `bad-request`
naming `reply_stream` (a gateway that validates the field before taking a slot)
offers hands-free; a `ready` (a gateway older than 6387aee, which ignores the
field and would hold a session slot for the probe) is cancelled at once and is
not an offer, nor are `disabled`, a refused upgrade (404 with hands-free off) or
no answer in 5 s. A page that is not offered probes again on
the next attend or pit open after 30 s. A refusal with code or close reason
`disabled` takes the row away for the rest of the page's life.

While it runs the composer is a read-only preview of the pending words that
grows over several lines, with no Send: Clear drops the pending words and keeps
listening, Stop (the pressed microphone) ends the session and puts the unsent
words in the box, and a line above names the stop rule ("Sends when: over and
out", the gateway's default, or the figaro's `system.handsfree.stop`, set with
`figaro set`). When the gateway says a message was sent the preview empties and
the turn arrives through the transcript like any other.

Each hands-free session is one object in `lib/handsfree.ts`, the only code in
fig web that asks for the microphone (a row in `web/test/fixtures/mic-owner.json`
fails on any other caller). It holds the tracks, its capture and playback
AudioContexts, the worklet and the socket, and it ends only through its one
idempotent `dispose(reason)`: Stop, opening another figaro, leaving the view,
signing out, `pagehide`, the page going hidden, and every server-side end all
call it. Dispose ends every track and closes the context at once; the socket
gets `end` and at most one more second to say `sent` or `done`.

Nothing is claimed before the microphone is granted: the Hands-free tap asks
for it first, and only a grant sets the audio session to `play-and-record` and
makes the two AudioContexts. A refusal, a dismissed prompt, or Stop, cancel,
navigation, unmount or the page going hidden while the prompt is open writes no
session type and makes no context, and a grant that lands after any of those
has its tracks stopped at once. A context made after the grant may start
suspended (iOS outside a tap); if either is still suspended 700 ms later the
composer shows Start audio, and one tap resumes both. Rows: the `handsfree`
section of `web/test/fixtures/audio-session-ownership.json` and the context
rows of `web/test/fixtures/handsfree-read.json` (simulated, not device
evidence).

Mute stops every microphone track and closes the capture context; nothing is
recorded and no frame leaves until Unmute, a tap that asks for the microphone
again in a new context. The socket and the pending words stay.

When the gateway's `ready` says `speaking`, the session reads aloud the reply
to each message it sent (never a reply to a typed message): it asks
`/audio/<aria>?follow=say` for that turn and plays the PCM through its own
playback context, made at the grant. Half-duplex: while a reply
plays the session sends zeros instead of the microphone and tells the gateway
`speaking`; after playback drains it keeps sending zeros for the room tail
(measured once per session from the go-ahead tick and the microphone level),
plays the tick so it ends at `quiet`, and then listens again. The composer says
"Paused while reading" and offers Stop reading; "Sending" shows between the
server's yes and `sent`. A refused send, a
failed decision or a lost connection turns hands-free off with the words in the
box and the reason in the status line. Hands-free lives in memory only; a reload
starts with it off. Opening another figaro turns it off.

Capture during a reply has two modes, chosen per page load by the query
(`?hf-capture=zero|release`, `&hf-gap=mute|fill|retire`; `state/hands-free.ts`
`handsFreeCaptureAtom`). `zero`, the default, is the above: the microphone stays
live and sends zeros while the reply plays. `release` ends every microphone
track when the first reply audio arrives and sets the platform session to
`playback`, so iOS can leave the two-way Bluetooth route while fig speaks; when
playback drains it sets `play-and-record` and asks for the microphone again in
the same capture context, and the tail's frames are zeros until `quiet` as in
`zero`. With `gap=mute` the release is bracketed by `mute` and `unmute` (the
gateway retires its speech stream and opens a new one). With `gap=fill` or
`gap=retire` it sends neither, and asks the gateway on the upgrade URL for
`reply_stream=fill` (it fills the gap between `speaking` and `quiet` with zeros)
or `reply_stream=retire` (it retires the stream for the reply); only a dev
gateway started with `--handsfree-reply-stream ask` takes the field. A gateway built
before the field (figaro-forms before 6387aee) ignores it and does not echo it:
the session then runs with no gap handling, and a microphone released for more
than the gateway's 10 s idle ends it. Any other
gateway refuses it before `ready` with an error `bad-request` whose text names
`reply_stream`, then close 1008; only that refusal makes the mode unavailable,
once: the session reconnects without the field on the same microphone and runs
zero-PCM, and the mode is not tried again on that page. A bare close, an auth
failure, `disabled`, any other `bad-request`, or anything after `ready` ends the
session as before. The shell's `data-hands-capture` names
the mode a live session actually runs.
The frame watchdog sleeps while the microphone is released. A refused or failed
request for the microphone ends the session like any other exit. Rows: the release
rows of `web/test/fixtures/handsfree-read.json`, and
`test/fixtures/handsfree-capture.json`, which measures turn gap, slow and failed
re-acquisition, tap to interrupt and the speaking window per mode in Chromium
and WebKit against the mock gateway.

## Audio

`packages/react/src/speech/audio-session.ts` is the one writer of
`navigator.audioSession.type`. It writes nothing until fig makes sound, so
opening fig, a typed send, waking it or a tap leaves his music playing. It asks
for `playback` when the first read-aloud clip goes active (so the ringer switch
does not silence it) and `play-and-record` while hands-free records (`playback`
while a released hands-free reply plays), and puts
`auto` back when the last clip ends, stops or fails, when the speech socket
drops mid-reply (the reply fails), on Voice off (which stops Read aloud too),
when the page is hidden or unloaded (read-aloud stops), on unmount, and on every
hands-free exit. A followed reply that starts while the page is hidden is not
played. Voice on and a send with Voice on only unlock voce's AudioContext;
Voice off and a hidden page suspend it again (voce.rest).
`web/test/fixtures/audio-session-ownership.json` holds the rows, run in jsdom by
`web/test/audio-session.test.ts` and in WebKit and Chromium by
`test/audio-session.test.py`.

- Read aloud is one of a message's tap actions (`jotai/components/message-tap.tsx`):
  a single tap on a settled reply or on his own message, or Enter or Space on
  it when focused, swings two glyphs out of the message's bottom edge (170 ms,
  origin on the edge): Read aloud (the tapped input, or a finished reply)
  and Copy text (the message's markdown source, never substituted rendered
  text). A second tap, a tap elsewhere, a double click or Escape closes
  it; links, code, drags, long presses, a selection and streaming replies are
  left alone. Targets are 44 px; the glyphs are 13 px in the muted ink, no ring.
  There is no Play beside a reply or in the turn head.
- Reading his own message sends `{type:"say", turn, source:"input", from:0, part}`
  on the same authenticated audio socket. No text leaves the client: the gateway
  resolves the original inquiry segment under attended aria auth. Input audio
  has its own identity and key (`<store>/<aria>:<turn>/input-0-<part>/out`), and
  uses the same voce player inside that input message. It never falls back to
  reply audio. The button is disabled until that connection sends `ready.input`
  as true; absent means false. The replay guard and socket queue enforce it too,
  including after reconnect or a server rollback. A capability probe uses
  `follow=say` while Voice is off, so opening actions synthesizes nothing.
- Read aloud replays the turn's stored copy by key (`audio/key/<store>/<aria>:<turn>/out`).
  When that answers 404 or 410 the player is dropped and the page asks the
  gateway to speak the turn: `{type:"say", turn}` on `/audio/<aria>`, which opens
  the socket for the ask. The gateway answers `audio.start` with `say: true`
  (played like a live reply), or `audio.stored` (play
  the stored copy again), or `error` with `bad-turn`, `open`, `silent`, `busy` or
  `speech`, shown on the strip for four seconds. A turn is asked once per press.
  Live audio the gateway speaks while the voice is off is ignored; audio asked
  for with Play is not.
- Voice speaks replies from the gateway's `/audio/<aria>` into the prose node
  that owns them, one voce player per turn (`jotai/lib/voice-hub.ts`). voce queues:
  a reply arriving while another speaks waits its turn.
- Read-aloud and hands-free stay apart. When hands-free goes live, whatever
  read-aloud is playing stops (a stored copy pauses, a live reply stops). While
  it is on, Voice does not follow live replies (hands-free speaks its own), and
  Read aloud is disabled, its title saying why.
- Voice and hands-free live in memory only: not in localStorage,
  sessionStorage or a cookie. A reload starts with both off.
- Capture for hands-free: `speech/capture.ts` turns the microphone into 40 ms
  frames of 16 kHz mono s16le (1280 bytes) through an AudioWorklet
  (`assets/figchat/pcm-worklet.js`); `speech/mic.ts` has `canRecord` and
  `micFault`. Nothing in the composer records.

The gateway contract (`audio.start`, `audio.chunk`, `audio.end`,
`audio.cancel`, `error`) is in figaro-forms `docs/gateway.md`.

## Glyph font

The microphone (U+F130, `glyphs.voice`, hands-free's), the paperclip
(U+F0C6, `glyphs.attach`) from figaro-forms 0.18.3, the speaker (U+F028,
`glyphs['audio.play']`, Read aloud and the Voice row) and the copy pages
(U+F0C5, zanni's `copyGlyph`, a message's Copy), the bell (U+F0F3, `bellGlyph`,
Notifications) and the warning sign (U+F071, `warnGlyph`, a kind that stands out)
come from a six-glyph
subset of Symbols Nerd Font (`assets/fontpack/fonts/symbols-nerd-subset.woff2`,
1248 bytes) declared as the family "Nerd Icons" and listed right
after VT323 in the mono stacks, so no other text falls through to it. The
subset is SIL OFL 1.1 (`OFL-symbols-nerd.txt`); the icons are Font Awesome 4 by
Dave Gandy, CC BY 4.0, credited in `THIRD-PARTY.txt`.

## Motion

Tokens on `.fw`: `--fw-pop` (zanni's spring), `--fw-spring` (a damped spring,
13% overshoot, for slides), `--fw-out` (exits never bounce); durations press
90ms, pop 320ms, slide 420ms, exit 160ms. Buttons press to 0.94. The reader's
new turn rises 8px on the spring; agent nodes fade in over 160ms; streaming
text never animates. The strip and the sheet enter from below and leave
downward in 160ms. Folds animate their height where `interpolate-size` exists.
`prefers-reduced-motion` sets every duration to 1ms, stops every loop, shows a
still glyph, and skips the View Transition. No boil anywhere.

## Laws

Server text enters only through `Plain` (`packages/react/src/text.tsx`), which boxes
control and bidi characters. No `dangerouslySetInnerHTML` and friends:
`test/text-sinks.test.ts` fails on any HTML-parsing sink in `web/src` or `packages/react/src`. Inline
`style` is used only for the measured `--fw-composer-h` on the root, through
the CSSOM. The views never touch `fetch` or `WebSocket`; `jotai/lib/attach.ts`, the speech
transport and the figaro-forms client do.

## Benchmarks

Three pieces let a harness measure figaro web offline.

Build stats. Every asset name Vite emits already carries a content hash, so
the files are immutable by name; `bin/figchat-bundle` now refuses an asset
whose name has none. It writes `STATS.json` beside `index.html` (served at
`/chat/assets/STATS.json`): `{version, total: {raw, gzip}, files: {name: {raw,
gzip, hashed}}}`, gzip at level 9, `hashed` false only for `index.html`,
`notify-worker.js` and `THIRD-PARTY.txt`.

Stable hooks. `data-testid` on `composer-input` (the textarea), `send`,
`transcript-scroller` (the `[data-zr-scroll]` element), `pit-grip`, and on
tree rows: `topology-row` and `form-row` (the trees carry `topology` and
`form`). Opening an aria runs `performance.mark("figchat:attach")` when the
view mounts and clears `window.__figchat`; the first painted frame after the
aria is live and scrolled to its place (two animation frames later) runs
`performance.mark("figchat:first-frame")` and sets
`window.__figchat.firstFrame = performance.now()`. No other globals.

Bench mode. `examples/aria-mock.js` `create` takes `history: N` (N turns on
the main aria, default 26, the old fixture) and `stream: {fps, bytes, chunk}`
(every prompt then gets one prose reply of `bytes` bytes, `chunk` bytes per
frame, one frame every `1000/fps` ms against a fixed deadline, defaults 30,
8000, 64; `[error]` still fails). `node test/figchat-server.js <bundle> [step]
[--history N] [--page BYTES] [--fps F] [--bytes B] [--chunk C]` passes them
through; `--page` is the server's page cap (default 3000), raise it so a
10000-turn history pages in a few reads. `figchat_kit.Endpoint(bundle, step,
**flags)` forwards the same flags. Without them nothing changes.

## Checks

`checks.figchat`: Vitest (routes, the Tree, work groups, audio
session, voice hub, composer, drafts, the pit Sheet, the app against
`examples/aria-mock.js` in-process), the nodi and voce node tests, the mock endpoint
and speech tests in `test/figchat.test.js`, and `test/figchat.test.py`, which
runs Chromium at 390 and 1280 (light and dark) against `test/figchat-server.js`:
the built bundle under the edge CSP and the mock over a real WebSocket. It
measures the composer (idle at most 76px, running at most 120px, the strip one
line, the last node above the composer), covers history, paging, deep links,
attach (photo and PDF in WebKit at iPhone size reach a turn and the reply names them, a refused file shows the gateway's words),
command mode (the colon, the verbs, a refused verb's reason, `:fork :12`, `:ls`, Enter on an empty line, the two-step Esc),
hostile text, send, steer, stop, fork, form deltas (the Δ table at 390 without sideways scroll), drafts, voice, hands-free,
the pits, and runs once with reduced motion to assert nothing computes a
duration over 1ms.

Left out: tables in markdown.

A bare root (no hash) creates an aria: once the link is live and the hash is
still empty, the page asks the endpoint for a figaro with the `landing` outfit,
or with no outfit when the endpoint answers that outfit is not declared, and
attends it. Any other error leaves the page without one; a reload of the bare
URL makes another.
