---
name: checks
description: What zanni-check asserts and why each guard exists. Read before adding, weakening or deleting an assertion, or when a check fires on a page that looks correct.
---

# zanni-check

Asserts on the **built page as text**. That is the layer no other test covered
when the effect was lost.

## The regression that produced it

A dead-CSS sweep matched one rule per line. It ate the last line of boil's
eleven-selector list and the `body` rule after it. The effect vanished with no
error, and nobody noticed until a human said the shimmer was gone.

Two defences came out of it. The structural one is that boil is applied through
one-line classes, which a line-oriented sweep cannot half-eat. This file is the
other.

It began as the stylesheet block of the figaro-libretto QA agent, made to stand
alone, and added one guard the original lacked: that some element wears the
classes, because a library can also fail by being perfectly defined and never
applied.

## How it reads the page

Assertions about what the document does read the page with its HTML and CSS
comments stripped, because zanni documents itself in comments that name the
very attributes being checked. The two old-bug guards (the dangling comma and
the body witness) read the raw CSS, since a dangling comma is a fact about the
file as written.

A component whose markup is built at runtime (`constructed` in the manifest)
has no class to find in the source, so "worn" is asked twice instead: the
script must build the classes it promises, and some element must carry the
component's `activator` attribute.

## zanni-inline

Each component replaces its marker wherever the author put it, conventionally
just inside `<body>`. Files named `*.head.html` (a stylesheet link and its
preconnects) go before `</head>` instead, since a warm-up that arrives after
the request it warms does nothing. A `*.gen.js` file generates its block from
the `--set` knobs: boil's filter defs depend on parameters, and SVG filter
attributes are not CSS, so the build is the only place such a knob can live. A
missing marker exits 2, and so does an unknown knob: a setting that quietly
does nothing is worse than one that fails.

## Guard families

| family | asks |
|---|---|
| injected | the marker was replaced, the block is present |
| manifest | every class the manifest promises has a rule, and some element wears it |
| component | the recipe survived: filter regions, discrete stepping, no threshold on stage |
| driver | no SMIL on the default path, reduced motion honoured, seed written only on change |
| old bug | no selector list left dangling on a comma |

## The body witness

The original bug left `body` inside a selector list rather than deleting it, so
the witness is:

> if `body` appears in the stylesheet at all, it must appear as its own rule.

A page that never styles `body` skips the check. Asserting unconditionally was
wrong: it fired on any page whose styling comes entirely from zanni components,
including Jinja templates, which do not author a `body` rule of their own.

## Jinja and other templates

`zanni-inline` is text substitution on the marker, so `{% %}` and `{{ }}`
survive untouched, and `zanni-check` reads the template as text. Verified on a
Flask template carrying both.

One caveat: the checker sees the template, not the rendered page. A class
emitted only inside a `{% if %}` branch still satisfies "some element wears it",
because the text is present either way.

## What it cannot see

It reads text. It cannot tell you a rule lands on the right box.

`.phosphor-soft` was once written as a bare selector, which painted the host
instead of its overlay and turned a panel opaque. Every assertion passed. The
guard added afterwards asserts the **selector shape** that makes the mistake
impossible, because that is the part text can check.

Rendering is still the last check. Look at the picture.

## Worn

A component counts as used if an element carries one of its classes **or** the
stylesheet reads one of its custom properties.

The second case is not a loophole. `fontpack` and `gesso` both document
consumption through variables: take `--fontpack-mono` and dress your own
selectors. Asserting classes alone failed a page that used the component
exactly as written.

The guard still catches the case it was built for: a component injected,
defined, and referenced by nothing.

A component's own injected block is excluded from that search. `fontpack.css`
reads `var(--fontpack-display)` itself, so searching the whole document made the
guard a tautology: it passed for a component nothing else referenced. The
question is whether the **page** uses it, so only CSS outside the component's
own block counts.

# Browser checks and core dumps

Every flake check and local app that starts a browser sets the soft and hard
core limit to 0 as its first line, and fails before any browser launches if it
cannot. Playwright WebKit can crash at teardown; with core dumps on, each crash
writes a core through systemd-coredump, and hundreds an hour saturated the
host's disk.

`checks.webkit-core-limit` is the regression check for that guard. It launches
WebKit once on a `data:` page, finds the `WPEWebProcess` workers under its own
process tree, and fails if none is seen or if any shows a core limit other than
soft 0, hard 0. It is part of `checks.release` (every check but `quick` and
`release` is), so it runs once per release run. It is not a requirement on
every launch.

## The export lists

`assets/manifest.json` lists the names that zanni-react, zanni-react/speech
and zanni-react/jotai export. Only the build of zanni-react compares the lists with the built bundles,
and it fails on one name too few. `checks.quick` builds it for that reason: an
export added without its name in the list shows there in a minute, and not in the
middle of a release check. `bin/zanni-react-exports BUNDLE --write` brings the
lists up to date.
