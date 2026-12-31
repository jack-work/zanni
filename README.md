# zanni

The visual effects of [figar.org](https://figar.org), extracted so other sites
can wear them. Named for the commedia dell'arte servant that Figaro descends
from: the one who turns up wherever he is needed.

This repository also holds figaro web, the browser client for
[figaro](https://github.com/jack-work/figaro). To host it yourself, start at
[docs/self-host.md](docs/self-host.md); it needs nothing but this repository.

A component is a directory under `assets/` plus an entry in
`assets/manifest.json`. No framework, no runtime. You wear a class and tune
with CSS custom properties. The one build step, `zanni-inline`, exists because
`filter: url(#id)` only resolves inside the same document, and it earns its
keep by running `zanni-check` on the built page so an effect cannot vanish
silently.

| component | effect | how | form | knobs |
|---|---|---|---|---|
| **boil** | type and edges shimmer as if redrawn each frame | `feTurbulence` steps a discrete seed into `feDisplacementMap`; type also gets a 0.4 blur and an alpha table that re-crisps the edge | SVG defs, CSS, JS | class variants `-squiggle` `-fine` `-strong` `-erode`; `--set boil.text.scale` etc. Lower `freq` bends strokes, higher `freq` erodes them. Match the variant to the type size |
| **gesso** | warm parchment ground, the palette, and light/dark | one `repeating-conic-gradient` on a 6px grid is a checkerboard; no image, no request. `--z-*` tokens resolve with `light-dark()`, so `color-scheme` or `data-scheme` turns the paper into the velvet stage | CSS | `--gesso-cell`, every palette colour, `--z-*` |
| **phosphor** | faint CRT scanline veil | a `repeating-linear-gradient` comb multiplied over a positioned box | CSS | `--phosphor-ink` `-pitch` `-line` `-strength`; `.phosphor-soft` ramps instead of stepping |
| **fontpack** | three faces, one job each | Jacquard 24 display, Source Serif 4 prose, VT323 technical. No element borrows another's face. Self-hosted: inlined as `data:` woff2, or served from `fonts/` | generated CSS, woff2 | `--fontpack-display` `-prose` `-mono`; `--set fontpack.faces=` |
| **glyphmark** | a photo as visible pixels | a genuinely small source magnified with `image-rendering: pixelated`. `lib.pixelate` shrinks and tints it in the build | CSS, Nix | `--glyphmark-size` `-border` `-ring`; `size` `colors` `saturation` `tint` |
| **scriba** | markdown into the page | escape first, mark up second, and an href must be on a scheme allowlist. A port of gluck-herald's `internal/md`, carrying its test corpus so drift is visible | CSS, JS | `--scriba-code-bg` |
| **stilo** | a textarea that gains Write/Preview and a technical face | previews through `scriba`, renders on tab rather than on keystroke, and stays the same textarea so a form still submits it | CSS, JS | `--stilo-face` `--stilo-field` `--stilo-min` |
| **heft** | pick a thing up, throw it, watch it settle back | composes via the CSS `translate` property so it never fights an animation, and raises the ancestor because a child cannot escape its parent stacking context | CSS, JS | `--heft-settle` `--heft-ease` |
| **parla** | Figaro speaks: the pixel head and a cartoon bubble from his mouth | a tilted, outlined bubble whose tail sits at `--parla-mouth` of the head; `say`, `quip`, `interrupt` (with an *AHEM* when it cuts a quip) and `rest` on `el.parla` | CSS, JS | `--parla-head` `-mouth` `-tilt` `-outline` |
| **filo** | the media player: chrome over a page's own video or audio, Sutro's shape in zanni's dress | pixel SVG icons, a scrubber whose fill follows a drag and commits one seek, a centre cluster on pause, a settings menu (speed, quality, sleep, chapters), key help, fullscreen, thumbnail previews from WebVTT; one keymap for keyboards, D-pads and remotes | CSS, JS | `--filo-icon` `-big` `-track` `-hit`; `autohide` `globalKeys` `qualities` `thumbnails` `boil` `fill` |
| **bacchetta** | the phone remote for casting: a cast button with a dropdown of screens, and a remote that opens on cast | pixel keys, a tight D-pad, a scrubber that seeks once per drag; a bottom sheet on a phone, a card bottom-right on wide screens, a 60px bar minimised; every control an event the page forwards | CSS, JS | `--bacchetta-z` `--bacchetta-key`; `boil` |
| **proscenio** | the shared header: one bar for keel, aguatv and the TV | the page hands it slots; it owns the order, the 900px fold, hide on scroll with keel's tap guards, drawers on three sides, focus and keys; `mode: 'tv'` never folds | CSS, JS | `--proscenio-ground` `-ink` `-rule` `-scale` `-bar` `-z` |
| **voce** | the per-message audio player: a reply speaks while it is still being written, then replays | live PCM frames queued as `AudioBufferSourceNode`s behind a 120 ms jitter buffer (no `MediaSource`, so an iPhone plays it); the stored copy on a plain audio element, scrubbed by a range input over a `progress` fill; one voice at a time | CSS, JS | `--voce-hit` `-thumb` `-bar`; `.voce-big` |
| **rotolo** | thin scrollbars on the page and every scroll container in it | Firefox gets `scrollbar-width` and `scrollbar-color` on `.rotolo, .rotolo *`; Chromium and Safari get `::-webkit-scrollbar*`, kept apart because Chromium drops the webkit pseudos (and the thumb hover) once `scrollbar-color` is set | CSS | `--rotolo-thumb` `-thumb-hover` `-track` `-size` |
| **tips** | a tooltip that waits for a rest, then locks so you can read, select and drag it | a timer bar fills over `lockDelay`; locked tips take the pointer, click pins, Esc closes. Each depth reuses one stylesheet rule for placement, so no inline style | CSS, JS | `--z-unfold`; `lockDelay` `hoverIntent` `skipDelay`; needs the v2 tokens |

## Use

```nix
inputs.zanni.url = "github:jack-work/zanni";

packages.default = zanni.lib.mkBoiledSite {
  inherit pkgs;
  pname = "my-site";
  src = ./www;
  components = [ "boil" "gesso" ];
};
```

Put `<!-- zanni:boil -->` in the page, wear `class="boil-text"`, done.
`examples/card.html` opens in a browser with no build step.

Each page in `pages` (default `[ "index.html" ]`) must carry the marker of
every component in `components`; a missing marker fails the build, since a
site whose effect silently did not arrive is the failure zanni exists to stop.
`files` lays extra files over the source tree, name to derivation or path, for
generated assets a site should not keep in git (a `lib.pixelate` output, say).
`packages.default` is the tools with the assets they inline; `packages.assets`
is the raw component files alone, for a consumer that bundles them itself.
`checks.example` rebuilds `examples/card.html` from its source and fails when
the committed copy differs.

## Cost

Measured in Chrome 145, headless, CPU raster. Ratios transfer, absolutes do
not. Intensity is free: the loud variants are within noise of the default.
Area is roughly linear and then flat, because offscreen content is not
rastered. What costs is animating at all, and a SMIL `<animate>` costs about
11x the JS driver because it re-rasters every frame instead of on change,
which is why the driver is JS and why `heft` drops the filter while held.

Full numbers and the laws for each component are in `docs/`.

## figaro web

`web/` is figaro web, the browser client for
[figaro](https://github.com/jack-work/figaro), built on these components. How it
is built, served and deployed, and how to host it elsewhere:
[docs/fig-web-architecture.md](docs/fig-web-architecture.md).

## Checks

`nix build .#checks.<system>.release` is the release check: every unit and
browser test, in the sandbox, with `checks.quick` as the fast subset. Timing
assertions in it are report-only: they run, print their number and write
`timings.json` (name, value, limit, unit, over, rev, load) into the check
output, and never fail the build, because they track the load of the box and
not a regression. Budgets still fail in one place: `nix run .#perf` takes
`/tmp/zanni-perf.lock`, runs the figchat bench against `bench/budgets.json`
and the fuzz campaigns, writes `zanni-timings.json` and `zanni-bench.json`
to `$ZANNI_PERF_OUT` (default the current directory), and exits non-zero when
a budget is over or a fuzz campaign finds a real failure. Run it on a quiet
box.

`checks.line-length` (in both tiers) holds component sources (JS, TS, TSX
and CSS under `assets/` and `web/src`) to 100 columns, the width most of the
code already kept. `line-length.json` names the roots, the generated files it
skips and, under pending, each file still owed with its count of long lines. A
pending file fails if its count grows, and fails until its count is lowered
when it shrinks. `bin/zanni-line-length --all` shows every line still over.

## Provenance

Source of truth is keel at `git@spain:jack/zanni.git`, browsable at
`keel.kelliher.info/jack/zanni`; GitHub is a mirror pushed on every receive,
and is what consumers name because a flake input must be fetchable without
spain's SSH. `gesso`, `phosphor`, `fontpack` and `glyphmark` are names I chose
and the owner has not ratified; a rename costs one directory and one class prefix.
