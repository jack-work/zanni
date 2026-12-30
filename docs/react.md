---
name: react
description: zanni-react, the React component package under packages/react. Read before adding a component, moving one out of figaro web, or consuming the package from another site.
---

# zanni-react

One package, one version (the zanni version). `zanni-react` is state-free: components take props and callbacks, peer
dependency react only. `zanni-react/jotai` binds them to figaro-forms and Jotai: the state atoms, the voice hub, and the bound components. `zanni-react/speech` is the microphone and the voice player, for a page with or without a figaro. `zanni-react/styles.css` is the CSS.

| export | what |
|---|---|
| `Button`, `ButtonGroup` | the z2 control scale (`size` compact or default, `variant` outline, quiet, ghost, accent); `aria-pressed` makes a toggle |
| `Sheet` | scrim and bottom sheet: Escape, focus in and back, Tab trap, keeps its content through the exit animation |
| `Shell`, `useScheme` | the page chrome: a header with slots `mark, identity, nav, status, tools, actions` (nav, status and tools fold into a ⋯ menu below `breakpoint`, 900; `fold` names more) over `#main`. `hosts({main})` fires once after the first commit so a vanilla view can mount into it. Id `#b-scheme`. Below the breakpoint the header is fixed and leaves on scroll down, returns on scroll up, on a short tap at the top, or on focus, and writes `--proscenio-height`, `--proscenio-pad` and `--proscenio-shown` (the second is the height of a spacer that opens `#main`, the third is the `top` for sticky rules and the `scroll-margin-top` for anchors inside it). `useScheme(storage, onScheme)` owns `html[data-scheme]` (light or dark; `data-theme` is the site's look and stays the page's own): it follows the system until a pick that differs from it is stored under `<storage>.scheme` |
| `BlockView` | one markdown block (paragraph, heading, list, quote, code, table), memoized on its content: a streaming reply re-renders only its trailing block, and a closed message draws the same way |
| `FigaroSays`, `figaroHead` | Figaro says a line: [parla](parla.md)'s head and bubble, static. `head` defaults to `figaroHead`, the shipped `assets/parla/figaro-head.png` as a `data:` URI; a page whose policy refuses `data:` images passes a served one. `live` makes the bubble a polite live region. A new string line pops the bubble again. `FigaroSays` is unstyled without `parla.css`: the bundle ships it beside `index.css` (`react/<version>/parla.css`) and a page that renders `FigaroSays` links both. `index.css` leaves it out so pages without Figaro do not carry it |
| `ActionBar`, `Fold` | hover-reveal per-row actions (always on the last row and on touch); a details with a spring-height body |
| `Tree` | the pager's formView in a browser: one row per `formNode` (`key: value` leaves aligned per parent, `name (N)  child · labels` closed, `name (N)` open, indented by depth with a disclosure caret (`.zr-tree-disclosure`) and no guide characters, no header; rows may carry a `role`, a `mantra` and a `here` mark, each with `data-tone`), a cursor row with j/k/u/d/gg/G (and ^N ^P PageDown PageUp, e ^E ^Y scroll without the cursor), `l` open, `h` close or climb, Enter toggles or calls `onActivate`; with `onEdit`, `c` or a tap on a leaf calls it instead; `keys` hands any other key (`^x` for ctrl chords) and the cursor row to the caller; `/` finds as the pager's `/` does (fzf's scoring over each row's path and the leaves of its `row`, `'exact ^prefix suffix$ !not k:key v:value` terms; ^N ^P or the arrows step the hits, Tab flattens, Enter keeps the hit and opens its parents, Esc returns the cursor); the finder is the lazy `tree-find` chunk, fetched when the pointer is not coarse; `treeRows` is the pure walk |
| `Pit`, `PitList`, `PitRow` | the drawer whose head is the composer or a bare tab, dragged by transform to closed, half (on a screen at least `PIT_HALF_MIN` tall) or full, and its rows |
| `TurnView`, `ProseView`, `ToolView`, `ThinkingView`, `WorkGroup`, `TranscriptContext` | the nodi transcript as React; the context carries app hooks: per-turn actions, what to draw under a reply (`below`) and `nameOf`, the name an aria id is shown by. A tool item draws from `label`, `head`, `body` and `diff` (nodi reads `head_arg` and `body_arg` out of the node's args, partial JSON included). A `TurnModel` with `deltas` wears the `Δ` head button and its table |
| `deltaRowsOf`, `cellLine`, `keyColumns`, `valueLines` | the pager's form-delta rows from a turn's or node's `formDeltas` (pure; `forked` drops the fork's birth keys) and their cells, key width and open lines |
| `useTranscriptScroll`, `LatestPill`, `swoop` | the one owner of the transcript's scroll: it holds whether the reader is pinned to the end, windows the turns around the reader (turns far above and below are one spacer each), and is the only writer of the scroll root's `scrollTop`. The reader lets go on a wheel up, a downward drag, an up key or a scroll away from the end, and is pinned again by Latest, by `toEnd`, or by scrolling to within `NEAR_BOTTOM` of the end. While pinned, every commit and every resize puts the view on the end. `latest(list)` pins, moves the window to the last turns, scrolls to the end once they are measured, and swoops the list in; `reveal(turn)` moves the window to a turn and scrolls it to the top once it is mounted; a prepend of older turns shifts the view by their height so the reader keeps their place. `watchScroll` listens where the root's scroll events fire (the window for the page, the element otherwise) |
| `nodi`, work helpers | the framework-free nodi module and the pure grouping and timing functions |
| `Glyph` | a glyph centred by its ink box rather than its advance box, so VT323 and fallback faces centre alike in a pill, a pit row or a button: drawn once per font and glyph on a canvas, its ink read back, the offset held as a zero-length `translate` animation, which the edge CSP lets through where a style attribute or an inserted rule is refused |
| `Pill`, `PillPair` | a small round glyph button named by `aria-label` (optional `pressed`, `disabled`, `title`), and a joined pair of them; `Composer` takes `attach`, `command` and `sendGlyph` and lays them out |
| `Composer` | the message box: attach, input and the command and send pair on one row until the draft outgrows the row, then the input takes the full width with the pills under it, and goes back when the draft is empty. The change is applied once and played as a FLIP on transform alone (reduced motion snaps), on the same textarea, so focus and the keyboard stay. It writes its height to a CSS variable. For a line that is not a message it takes `prompt` (a glyph left of the input), `hints` (drawn above the row), `onEscape`, `onTab` (a Tab with no Shift) and `enterRuns` (Enter submits on a coarse pointer too) |
| `Tray` | the composer's attachment chips: name, kind and size, uploading, ready or failed (the failure text replaces the size), a remove button that does not take focus; the `Composer`'s `tray` slot draws it above the row |
| `Hints` | completion chips (a chip that cannot run is dashed and carries its reason as its title; picking one does not take focus from the input) over a usage line, or a refusal in its place |
| `QueueBoard` | the deploy pipeline as a board: one row per commit (short sha, repo, ref), one column per `deploy.step` (queue, review, merge, build, dev deploy, prod deploy, cut), each cell the duration and outcome (ok, fail, skip; empty when the step never ran) with site, unit, actor, cand and box in its tooltip, and per step (and per `phase`, when figscope reports one, as a sub-column keyed step plus phase) a head of count, failure rate, p50 and p95. Controlled: `data` is figscope's `/api/deploys` body, `env` (dev, prod) and `since` (24h, 7d, 14d) are toggles that call `onEnv` and `onSince`; `sinceOf` turns a window into the RFC3339 the route wants |
| `duration`, `clock`, `time`, `stamp`, `bytes`, `clip`, `plural`, `shortId` | the one formatting for each thing a screen prints: `duration` (850ms, 1.2s, 12s, 1m 5s, 1h 4m, 2d 3h), `clock` (1:05, for a running counter), `time` (local hour and minute), `stamp` (local date and second), `bytes`, `clip` (first line, cut with an ellipsis), `plural` (1 file, 3 files), `shortId` (the first eight characters of an id, without its `@`) |
| `useLinger`, `transition`, `reducedMotion` | motion helpers that honour prefers-reduced-motion |
| `useMedia`, `useTick`, `Spinner` | a media query as state, the clock read again each period (`null` stops it), the running glyph cycle that holds still under reduced motion |

Rules: no atoms, no fetches, no figaro names in this entry; class names are `zr-*`; motion and size come from the `--zr-*`
and `--z-*` tokens, which an app aliases to its own (figaro web sets `--zr-mono`, `--zr-prose`, `--zr-edge-*`). Tests live
in `web/test/react` and run with the app's.

figaro web resolves the package by alias to `packages/react/src` (vite.config.ts, tsconfig paths), so one lockfile and one
nix build cover both.

## Served bundle
`packages.zanni-react` (flake output) builds the three entries and the runtime to immutable directories. An `<address>` is the version of `assets/manifest.json`, a dash, and the first 12 hex digits of the sha256 of the directory's `SHA256SUMS` (`0.64.0-1a2b3c4d5e6f`), so a changed byte always changes the path, with or without a new version, and each directory has its own:

```
$out/react/<address>/{index.js,index.css,index.d.ts,parla.css,SHA256SUMS}
$out/react-speech/<address>/{index.js,index.css,index.d.ts,pcm-worklet.js,SHA256SUMS}
$out/react-jotai/<address>/{index.js,index.css,index.d.ts,SHA256SUMS}
$out/runtime/<address>/{react.js,jsx-runtime.js,react-dom-client.js,figaro-forms-glyphs.js,SHA256SUMS}
$out/manifest.json
```

`manifest.json` holds the version and the path of each directory: `{ "version": "0.64.0", "paths": { "react": "react/0.64.0-1a2b3c4d5e6f", ... } }`. A site reads it when it is built and writes `/zanni/` + `paths.react` + `/index.js` into its import map. Never write an address by hand, and do not serve `manifest.json` as immutable.

Serving contract for the backend (`gateway.spain-upkeep`):

- Route `/zanni/<path>/` to `$out/<path>/` for each of the four paths. A matcher for an address is `[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?-[0-9a-f]{12}`. The directories of every release can sit side by side.
- A directory never changes once published: `Cache-Control: private, max-age=31536000, immutable` (private because the site sits behind login), no revalidation. New bytes or a new version are a new directory. Serve `.js` as `text/javascript`, `.css` as `text/css`, `SHA256SUMS` as `text/plain`, `index.d.ts` as `text/plain`.
- Same origin only. The edge CSP stays `script-src 'self'`; no file contains inline script or style, a `data:` or `blob:` module, `eval` or `new Function` (`checks.zanni-react` fails the build otherwise). `pcm-worklet.js` is a file beside `index.js` because an audio worklet module is a script and `data:` is refused; the speech bundle loads it as `new URL("pcm-worklet.js", import.meta.url)`, so it must stay in the same directory as `index.js`.
- `SHA256SUMS` is `sha256sum -c` format over the other files of its directory.
- `runtime/<address>/` is the same-origin ESM a host without a bundler maps the bare imports to: `react.js` (React, one copy, named exports and a default), `jsx-runtime.js`, `react-dom-client.js` (createRoot, hydrateRoot, and react-dom's createPortal and flushSync; it imports `react` and carries no second React). Map both `react-dom` and `react-dom/client` to it: flushSync works only from the copy that renders the page. The last is `figaro-forms-glyphs.js`, built from the same pins as the page's own `package-lock.json`. The files are production builds with no imports among them except react-dom-client's `react`. Served under the same rules as the other directories, at `/zanni/runtime/<address>/`.
- The route serves nothing else: jotai, figaro-forms (beyond its glyphs) and react-dom's other entries are not in the bundles and not served here.

Externals, resolved by the page's import map (one React per page, one trace and one voice hub):

| bundle | bare imports it leaves |
|---|---|
| `react` | `react`, `react/jsx-runtime`, `react-dom`, `figaro-forms/glyphs` |
| `react-speech` | none |
| `react-jotai` | `react`, `react/jsx-runtime`, `react-dom`, `jotai`, `figaro-forms/aria`, `figaro-forms/aria/jotai`, `figaro-forms/catalog`, `zanni-react`, `zanni-react/speech` |

`react-jotai` imports the core as `zanni-react` and the sound as `zanni-react/speech` rather than copying them, so map both to the `index.js` of the same version. Two copies of the speech entry would be two owners of the page's audio.

Import map (see `examples/react-bundle.html`; `examples/shell.html` maps React to `/zanni/runtime/<address>/`):

```
{ "imports": {
  "react": "/vendor/react/index.js",
  "react/jsx-runtime": "/vendor/react/jsx-runtime.js",
  "figaro-forms/glyphs": "/vendor/figaro-forms/glyphs.js",
  "zanni-react": "/zanni/react/<address>/index.js" } }
```

An inline import map is a script to the CSP: `script-src 'self'` refuses it unless the policy also carries its hash (`'sha256-...'` over the exact text between the tags), and external import maps are not supported by browsers. A page that cannot carry the hash bundles `zanni-react` through its own bundler from the same files.

Styles: link `index.css` of the core beside the page's z2 token and control CSS, and `parla.css` of the core as well if the page renders `FigaroSays` (it needs the z2 tokens and the fontpack faces, see [parla](parla.md)); `index.css` of `react-speech` and `react-jotai` is empty and exists so all directories have the same shape. Types: `index.d.ts` is a script file of ambient module declarations (`zanni-react`, `zanni-react/speech`, and `zanni-react/jotai`, which refers to the declarations of the other two, so load all three); add them to a TypeScript project with `/// <reference path>` or `include`. The manifest's `react` entry lists every export of each bundle under `bundle.exports`, and `checks.zanni-react` fails when it differs from the built files.

## zanni-react/speech
The parts of a page that hears or speaks, without React, Jotai, figaro-forms or any telemetry (`web/test/react/boundary.test.ts` fails when it reaches for more, `zanni-react-check` when its bundle imports anything).

| export | what |
|---|---|
| `browserMedia`, `canRecord`, `micFault` | what this browser offers, whether it can record, and a refused or missing microphone in words |
| `openAudio`, `captureFrames` | the audio context, to be opened in the tap itself, and the microphone as 40 ms frames of 16 kHz mono s16le with a level, through `pcm-worklet.js`. The page asks for the stream, owns it and stops its tracks |
| `AudioSession`, `setPlatformSession` | the one writer of `navigator.audioSession.type`: `playback` while a clip sounds, `play-and-record` while recording, `auto` when both are over. A page makes one and hands `setPlatformSession` in |
| `voce` | the [voce](voce.md) player: live PCM and stored clips |

## zanni-react/jotai
`AriaView`, `StatusBar`, `BoundPit`, `TurnActions` and the atoms behind them (`bootAtom`,
`routeAtom`, `rosterAtom`, `composerAtom`, `draftAtom`, `audioSessionAtom`, `pitViewAtom` and the rest). Needs jotai
and figaro-forms 0.14 (both peer dependencies of this entry only). figaro web is `app.tsx`, `main.tsx` and `styles/`: it mounts
these under `.fw` and styles the `fw-*` hooks. `web/test/react/boundary.test.ts` fails if the root entry imports jotai or
figaro-forms values, or if shipped code carries a comment.

Command mode is the pager's `:` line. `lib/command.ts` is pure: `tokenize` (quotes, backslash, `--`), `planOf` (the catalog's
`pagerCommand`, `webCommands` and `commandBounds` turn a line into a run, a refusal with its reason, or nothing), `suggest`
(verbs, arias from the tree, keys of the bound form, outfits from `angelus.outfits`, `state` subcommands, usage for the rest) and
`applyCandidate`. `state/command.ts` holds `commandAtom(key)` (on, line, why, shut) per aria and `runCommandAtom`, which runs a plan
through the existing atoms: `forkAtom`, `mintFigaroAtom`, `interruptAtom`, `boundFormWriterOf` for set, unset and toggle,
`goAtom`. It returns the outcome the composer shows: a note, a pit view to open, or the help sheet.
The grammar is the pager's: `:fork 12` reads 12 as an aria id prefix and `:fork :12` is turn 12. Enter on an empty line leaves command mode.
Escape closes the completion chips first when a line is typed and chips show (`shut`, cleared by typing or Tab), and leaves on the next.

Attachments: `lib/attach.ts` (limits, `uploadFile`, the size and kind words) is pure; `state/attach.ts` keeps a list per aria
(`attachmentsAtom`), uploads one file at a time (`addFilesAtom`), and gives `sendAtom` the ids (`readyIdsAtom`, which uploads
again what the gateway is about to forget). `bootAtom` carries `attachUrl` (`data-attach`, default `attach`).

Voice and trace code is the app's: `jotai/audio` holds `speech` and its types, `jotai/telemetry` holds the session id and the spans, and this entry exports only `configureTraces`, `traceDial` and `sessionUrl` from them.

Browser spans: `telemetry/trace.ts` makes one root span per user action (`beginAction` or `traced`: send, speak, fork, create, attach), service
`figaro-web`, attributes `figchat.session`, `figchat.action` and `figaro.aria`, never text, params or URLs. `traceDial` wraps the
endpoint's dial and stamps the latest action's W3C `traceparent` into `figaro.qua` params; `traceHeaders` does the same for the audio
key and attach fetches, next to `X-Figchat-Session`. Failures become an error span and a log record carrying only `error.type` and the
status. `configureTraces(base)` (`data-otel`, default `otel`, resolved against the page, so `/chat/otel/v1/traces` and `/v1/logs`)
batches every 10 s, on `pagehide` and when the page hides (sendBeacon, else keepalive fetch), keeps at most 512 of each, and gives up
for the page after a 401, 403, 404 or 405. Set `data-otel=""` to turn it off.

`assets/manifest.json` lists the names each bundle exports. Do not edit that list by hand: after adding or removing an export run `node ../bin/zanni-react-build /tmp/zr && node ../bin/zanni-react-exports /tmp/zr --write` from `web/`. The names are written one to a line, sorted, and `packages.zanni-react` fails when the list is not current.
