# fig web: architecture

How figaro web, the browser client for figaro, is built, served and
deployed at fig.kelliher.info, and what it takes to host the client
somewhere else. The same material is drawn as boxes and arrows in
[examples/fig-blueprint.html](../examples/fig-blueprint.html); this page
reads on its own without it.

As of zanni v0.45.0 (December 2026).

## The pieces

A request crosses four parts, each from its own repo:

| part | repo | what it is |
|---|---|---|
| client | zanni (`web/`, `assets/`, `packages/react`) | a static bundle: React and Jotai over zanni's components |
| aria client library | figaro-forms (vendored into zanni) | JSON-RPC over WebSocket, the aria stream, the Jotai atoms |
| edge | kelliher-web (`lib/figchat-*.nix`) | Caddy routes: sign-in, headers, static files, proxy to the gateway |
| gateway | figaro-forms (`packages/bridge`, `figaro-gateway`) | fronts the figaro daemon for the page; adds speech, dictation and attachments |
| daemon | figaro | holds the arias; the gateway reaches it over its door |

The browser loads the bundle from the edge, then opens a WebSocket back
to the edge. The edge passes it to the gateway, the gateway to the
daemon. The page never speaks to the daemon directly.

## Client

- React 19, Jotai 3, TypeScript, built with Vite and tested with Vitest.
  Source in `web/src`; shared components and atoms in `packages/react`.
- figaro-forms arrives as an npm tarball in `web/vendor`, pinned by
  `package-lock.json` and recorded in `web/vendor/SOURCE.json`.
  `bin/figchat-vendor-forms TAG` replaces it. It carries the WebSocket
  dial, the JSON-RPC client and `figaro-forms/aria`, which reads one
  aria's stream at a time.
- zanni's framework-free components (gesso, nodi, voce, parla, ...) stay
  as they are. React imports nodi's pure functions and draws the DOM that
  `nodi.css` expects, so the sheets apply unchanged.
- The page reads its endpoints from data attributes on `#app` in
  `index.html`: `data-endpoint` (default `rpc`), `data-audio`,
  `data-stt`, `data-attach`, `data-otel`, and `data-store`, the name of
  the daemon store it attends. Each is a URL relative to the page.
- Client details: [docs/figchat.md](figchat.md).

## Build

`nix build .#figchat-shell` runs tsc, `vite build` and Vitest, then
`bin/figchat-bundle` flattens `web/dist` into one directory:

- `index.html`, which loads `./assets/<file>`;
- every other file, each with a content hash in its name;
- `THIRD-PARTY.txt`, `STATS.json` (sizes) and `SHA256SUMS`.

The build is deterministic: `nix build --rebuild` gives the same
`SHA256SUMS`. `figchat-bundle` refuses an `index.html` with an inline
script, a `<style>`, a `style=` or an `on*=` attribute, because the
CSP forbids them.

kelliher-web wraps the bundle for serving: gzip, brotli and zstd copies
of each text file (kept only if smaller), a sha256 `.etag` file per file,
and the CSP hash of any import map in `index.html`.

## Edge

Caddy on the home server, with Authelia in front. The routes come from
one generated file, `lib/figchat-routes.nix` in kelliher-web. Nothing
under `/chat` is reached before sign-in.

| path | method | goes to | notes |
|---|---|---|---|
| `/chat` | any | redirect to `/chat/` | the page must end in `/` so its relative URLs resolve |
| `/chat/` | GET | `index.html` | CSP, `Permissions-Policy: microphone=(self)`, `Referrer-Policy: no-referrer`, `Cache-Control: private, no-cache` |
| `/chat/assets/*` | GET | bundle files | precompressed, etag files; hashed names `private, max-age=31536000, immutable`, others `private, no-cache` |
| `/chat/rpc` | WebSocket | gateway `/rpc` | the conversation: JSON-RPC |
| `/chat/audio/<aria>` | WebSocket | gateway | speech of a reply as it is written |
| `/chat/audio/key/*` | GET, HEAD | gateway | stored speech, with `Range`; cached immutable on 200 and 206 |
| `/chat/stt`, `/chat/stt/*` | POST, WebSocket | gateway | dictation: a recorded clip, a re-run, or a live stream |
| `/chat/attach` | POST | gateway | images and files, up to 11 MiB |
| `/chat/otel/v1/{traces,logs,metrics}` | POST | an OTLP collector | the page's own traces; JSON or protobuf, up to 512 KiB |
| anything else under `/chat/` | | 404 | |

On every gateway route the edge strips `/chat`, adds a secret
`X-Figaro-Edge` header (and removes any the browser sent), and turns off
response buffering so frames and audio stream. Sign-in sets `Remote-User`.

The CSP on `/chat/`:

```
default-src 'none'; script-src 'self' <import map hash>; style-src 'self';
img-src 'self' data:; font-src 'self'; media-src 'self' blob:;
connect-src 'self' wss://<host>; manifest-src 'self'; base-uri 'none';
form-action 'none'; frame-ancestors 'none'
```

The manifest is fetched behind sign-in, so its link carries
`crossorigin="use-credentials"`, and it is served as
`application/manifest+json`.

## Gateway

`figaro-gateway` (figaro-forms, [docs/gateway.md](https://github.com/jack-work/figaro-forms/blob/main/docs/gateway.md))
trusts the edge and nothing else. It refuses any request without the
edge secret (at least 32 bytes) or whose `Remote-User` is not the one
admin it was started with. A request with an `Origin` must come from the
gateway's own host or from an origin given with `--origin`.

`/rpc` passes JSON-RPC through to the daemon, one upstream connection
per page, but only for an allowed list of methods and fields; anything
else is refused with an error that names it. Speech and dictation go to
a separate speech service; attachments to the gateway's own store.

## Daemon

The figaro daemon holds the arias. The gateway dials its door, a
WebSocket, over the private network. The page sees the same
`figaro.aria` frames the terminal pager does.

## Deploy

Production:

1. A change lands in zanni and is tagged.
2. The server's flake bumps its pin of zanni.
3. A server release rebuilds and switches. kelliher-web regenerates the
   routes and wraps the new bundle.

Development, at fig.kelliher.dev: the git host builds every pushed
branch into a pool and serves it with the same route file, but with
mutable caching and a separate dev gateway. No release is needed, and a
push is visible in about a minute.

## Hosting the client elsewhere

The client is a directory of static files, so any static host or CDN can
serve it. What it cannot do alone is reach the gateway: today that must
happen on the same origin, behind the same sign-in.

### The bundle

From a clone: `npm ci && npm run build` in `web/`, then
`bin/figchat-bundle OUT web/dist` at the top. `nix build .#figchat-shell`
gives the same directory where the flake's figaro-forms input can be
fetched. Set `data-store` and the other `#app`
attributes in `index.html` before you publish if your paths differ.

Serve `index.html` at a path ending in `/`, say `/chat/`, and every other
file beside it under `assets/` (`/chat/assets/`). Redirect the path
without the slash to the one with it. Any base path works, because every
URL in the page is relative.

### Headers

- `index.html`: the CSP above, with `connect-src` naming your own host
  and `script-src` carrying the sha256 of an import map if the page has
  one (kelliher-web's `lib/import-map-hashes.py` computes it);
  `Permissions-Policy: microphone=(self)` for dictation;
  `Referrer-Policy: no-referrer`; `Cache-Control: no-cache`.
- Hashed files (`name-XXXXXXXX.js`, `.css`, `.woff2`, `.png`):
  `Cache-Control: max-age=31536000, immutable`. Everything else under
  `assets/`: `no-cache`.
- `.webmanifest` as `application/manifest+json`, `.woff2` as
  `font/woff2`.
- Add `private` to the cache headers when the files sit behind sign-in,
  so a shared cache does not keep them.
- Precompressed copies are optional; the host's own compression is fine.

### Reaching a gateway

The page dials `rpc`, `audio`, `stt` and `attach` relative to itself,
sends its `fetch` calls with `credentials: "same-origin"`, and the
gateway sends no CORS headers. So the static host must also route these
paths under the same origin to the gateway:

| path under the base | to the gateway | needs |
|---|---|---|
| `rpc` | `/rpc` | WebSocket upgrade, long-lived, no buffering |
| `audio/*` | `/audio/*` | WebSocket, plus GET and HEAD with `Range` for `audio/key/*` |
| `stt`, `stt/*` | `/stt`, `/stt/*` | POST bodies up to 10 MB, and the WebSocket `stt/stream` |
| `attach` | `/attach` | POST bodies up to 11 MiB |
| `otel/v1/*` | an OTLP/HTTP collector, or nothing | optional: answer 404 and the page stops sending; or set `data-otel=""` |

Strip the base path, drop any `X-Figaro-Edge` from the browser, add your
own edge secret, and set `Remote-User` from your sign-in. A CDN with
path rules (send these paths to an origin, the rest to storage) does
this; so does any reverse proxy in front of a bucket.

Serving the page from one origin and the gateway from another is not
supported yet. It would need the page's fetches to send credentials
cross-origin, the gateway to answer CORS for that origin, the page's
origin passed to the gateway with `--origin`, absolute URLs in the `#app`
attributes, and `connect-src` naming the gateway's host.

### Auth in front

The gateway has no sign-in of its own; it believes whoever holds the edge
secret. So the proxy in front of it must:

- sign the person in before any gateway path, and before `index.html`
  and `assets/` too if the page itself should be private (the manifest
  link already sends credentials);
- set `Remote-User` to the name the gateway was started with as admin,
  and never pass a browser's own `Remote-User` or `X-Figaro-Edge`;
- keep the secret in a file the proxy reads, not in its config.

Any forward-auth proxy (Authelia, oauth2-proxy, Cloudflare Access with a
header rule) fits. If the gateway listens on loopback TCP rather than a
unix socket, `--peer` names the proxy's address, so only the proxy can
connect.
