# fig web: architecture

How figaro web, the browser client for
[figaro](https://github.com/jack-work/figaro), is built, served and deployed,
and what it takes to host the client somewhere else. As of zanni v0.64.0 and
figaro-gateway v0.29.0 (December 2026).

```
browser
  | https and wss, one origin
  v
edge (reverse proxy) ---- sign-in (forward auth)
  |-- /chat/, /chat/assets/*                   static files
  |-- /chat/otel/v1/*                          OTLP collector
  `-- /chat/rpc, /audio, /stt, /attach         + X-Figaro-Edge, Remote-User
        v
      figaro-gateway ---- speech service
        | WebSocket, bearer token
        v
      figaro daemon
```

## The pieces

| part | where it lives | what it is |
|---|---|---|
| client | zanni (`web/`, `packages/react`, `assets/`) | a static bundle: React and Jotai over zanni's components |
| client library | [figaro-forms](https://github.com/jack-work/figaro-forms), vendored into zanni | JSON-RPC over WebSocket, the aria stream, the Jotai atoms |
| edge | a private repo; any reverse proxy will do | sign-in, headers, static files, proxy to the gateway |
| gateway | figaro-forms (`packages/bridge`, `figaro-gateway`) | fronts the daemon for the page; adds speech and attachments |
| daemon | figaro | holds the arias |

The browser loads the bundle from the edge, then opens a WebSocket back to the
edge. The edge passes it to the gateway, the gateway to the daemon's endpoint.
The page never speaks to the daemon directly and holds no credential of its own.

## Client

- React 19, Jotai 3 and TypeScript, built with Vite, tested with Vitest. The
  entry is `web/src/main.tsx`; the app's code is in `packages/react/src/jotai`.
- figaro-forms arrives as an npm tarball in `web/vendor`, pinned by
  `web/package-lock.json` and recorded in `web/vendor/SOURCE.json`.
  `bin/figchat-vendor-forms TAG` replaces it.
- zanni's framework-free components (gesso, nodi, voce, parla and others) stay
  as they are. React imports nodi's pure functions and draws the DOM that
  `nodi.css` expects, so the sheets apply unchanged.
- The page reads its settings from attributes on `#app` in `web/index.html`:

| attribute | shipped value | meaning |
|---|---|---|
| `data-endpoint` | `rpc` | the JSON-RPC WebSocket |
| `data-audio` | `audio` | live and stored speech |
| `data-stt` | `stt` | hands-free, under `stt/handsfree` |
| `data-attach` | `attach` | file upload |
| `data-otel` | `otel` | base of the page's traces and logs; empty turns them off |
| `data-file` | absent, the host writes it | the address of the host's file site, whose pictures become thumbnails, asked at `file/<path>` |
| `data-picture` | `picture` | pictures kept in an aria |
| `data-notify` | `notify/` | notifications; without it the settings have no such line |
| `data-signout` | absent, the host writes it | the address of the sign-out page, opened with `?rd=` and the address to come back to; without it the settings offer no Sign out |
| `data-store` | absent | the store's name, `local` when absent; must equal the gateway's `--store` |
| `data-order` | absent | `off`: no Order; its address leads to the chat |
| `data-person` | absent | the name under which the reader acts in Order; absent, he only reads and edits fields |
| `data-environment` | absent | `dev` or `prod` in the traces; absent, told from the host |

Every address is relative to the page. A host that lacks a way says so with an
empty value (`data-audio=""`): the page then neither offers it nor asks for it.
The order page (`web/order/index.html`) takes `data-person` too.

More on the client: [figchat.md](figchat.md).

## Build

`nix build .#figchat-shell` runs tsc, `vite build` and Vitest, then
`bin/figchat-bundle` flattens `web/dist` into one directory:

- `index.html`, which loads `./assets/<file>`;
- the built files, each with a content hash in its name;
- `THIRD-PARTY.txt`, `STATS.json` (sizes) and `SHA256SUMS`.

`figchat-bundle` refuses an `index.html` with an inline script, a `<style>`, a
`style=` or an `on*=` attribute, because the page's policy forbids them, and any
built file without a hash in its name.

The author's edge then adds gzip, brotli and zstd copies of each text file (kept
only if smaller) and a file with the etag of each.

## Edge

Caddy with a forward-auth sign-in in front of it. Nothing under `/chat` is
reached before sign-in.

| path | method | goes to | notes |
|---|---|---|---|
| `/chat` | any | redirect to `/chat/` | the page must end in `/` so its relative addresses resolve |
| `/chat/` | GET | `index.html` | the headers below |
| `/chat/assets/*` | GET | bundle files | hashed scripts, sheets, fonts and images `private, max-age=31536000, immutable`; the rest `private, no-cache` |
| `/chat/rpc` | WebSocket | gateway `/rpc` | the conversation |
| `/chat/audio/<aria>` | WebSocket | gateway | speech of a reply as it is written |
| `/chat/audio/key/*` | GET, HEAD | gateway | stored speech, with `Range`; immutable on 200 and 206 |
| `/chat/stt/*` | WebSocket, POST | gateway | hands-free; the gateway's dictation routes, which the page has no button for |
| `/chat/attach` | POST | gateway | one image or PDF per request; the edge takes 11 MiB, the gateway 10 MiB |
| `/chat/picture/*` | GET, HEAD | gateway | a picture kept in an aria, by message and number |
| `/chat/notify/*` | GET, POST, DELETE | the notification sender | [figchat.md](figchat.md), Notifications |
| `/chat/notify-worker.js` | GET | the bundle's file of that name | `private, no-cache` |
| `/chat/otel/v1/{traces,logs,metrics}` | POST | an OTLP collector | JSON or protobuf, up to 512 KiB |
| anything else under `/chat/` | | 404 | |

On every gateway route the edge strips `/chat`, removes any `X-Figaro-Edge` the
browser sent, adds its own, and turns off response buffering so frames and audio
stream. Sign-in sets `Remote-User`.

The headers on `/chat/`:

```
Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self';
  img-src 'self' data:; font-src 'self'; media-src 'self' blob:;
  connect-src 'self' wss://<host>; manifest-src 'self'; base-uri 'none';
  form-action 'none'; frame-ancestors 'none'
Permissions-Policy: microphone=(self)
Referrer-Policy: no-referrer
Cache-Control: private, no-cache
```

The manifest is fetched behind sign-in, so its link carries
`crossorigin="use-credentials"`, and it is served as `application/manifest+json`.

## Gateway

`figaro-gateway`
([docs/gateway.md](https://github.com/jack-work/figaro-forms/blob/main/docs/gateway.md))
trusts the edge and nothing else. It refuses any request without the edge secret
(at least 32 bytes) or whose `Remote-User` is not the one user it was started
with. A WebSocket or a write that carries an `Origin` must come from the
gateway's own host or from one given with `--origin`.

`/rpc` passes JSON-RPC to the daemon, one upstream connection per page, but only
an allowed list of methods and fields; anything else is refused with an error
that names it. Speech goes to a separate speech service. Attachments are read by
the gateway, held for 15 minutes and spent by the message that names them.
Hands-free is off unless the gateway is started with `--handsfree`, and the page
shows it only where the gateway offers it.

## Daemon

The figaro daemon holds the arias. The gateway dials its endpoint, a WebSocket,
with a bearer token that it mints from the identity provider and renews before
it expires. With `--on-behalf-of` it acts as the signed-in user, and the daemon
applies that user's grants. The page sees the same `figaro.aria` frames as the
terminal pager.

## Deploy

Production:

1. A change lands in zanni and is tagged.
2. The server's flake moves its pin of zanni to the tag.
3. The server is rebuilt and switched.

Development: the git host builds every pushed branch and serves it at an address
of its own, with the same routes and a gateway for development. No tag and no
server switch are needed.

## Hosting the client elsewhere

Step by step, with a whole proxy config that was run: [self-host.md](self-host.md).

The client is a directory of static files, so any static host or CDN can serve
it. It still has to reach a gateway, and that must happen on the page's own
origin, behind the same sign-in. Standing up the gateway, the daemon's endpoint
and the speech service is in figaro-forms'
[docs/self-host.md](https://github.com/jack-work/figaro-forms/blob/main/docs/self-host.md);
where it differs from `docs/gateway.md`, the latter is newer.

### The bundle

`nix build github:jack-work/zanni/TAG#figchat-shell` works without access to the
flake's two private inputs, which only the parity, perf and fuzz apps ask for. With
npm, from a clone:

```sh
cd web
npm ci
FIGCHAT_BASE=/chat/ npm run build
cd ..
node bin/figchat-bundle OUT
```

- `FIGCHAT_BASE` is the absolute path the page is served at, with a slash at
  both ends (`/` alone for the root). It goes into the manifest's `start_url`
  and `scope`; every other address in the page is relative. The default is
  `/chat/`.
- Write `data-store` with your gateway's `--store` on `#app` in `OUT/index.html`. Change the
  other `#app` attributes only if your paths differ.

Serve `index.html` at the base path and every other file beside it under
`assets/` (`/chat/assets/`). Redirect the path without the last slash to the one
with it.

### Headers

- `index.html`: the four headers above, with `connect-src` naming your own host.
  If you add an import map, `script-src` needs its sha256.
- Files with a hash in the name (`name-XXXXXXXX.js`): `Cache-Control:
  max-age=31536000, immutable`. `THIRD-PARTY.txt`, `STATS.json` and
  `SHA256SUMS`: `no-cache`.
- `.webmanifest` as `application/manifest+json`, `.woff2` as `font/woff2`.
- Add `private` to the cache headers when the files sit behind sign-in, so a
  shared cache does not keep them.
- Precompressed copies are optional; the host's own compression is fine.

### Reaching a gateway

The page sends its requests with `credentials: "same-origin"` and the gateway
sends no CORS headers, so route these paths on the page's origin to it:

| path under the base | to the gateway | needs |
|---|---|---|
| `rpc` | `/rpc` | WebSocket, long-lived, no buffering |
| `audio/*` | `/audio/*` | WebSocket, plus GET and HEAD with `Range` for `audio/key/*` |
| `stt/*` | `/stt/*` | WebSocket; only for hands-free |
| `attach` | `/attach` | POST bodies up to 10 MiB, and the `X-Attach-Name` header |
| `otel/v1/*` | an OTLP/HTTP collector, or nothing | on a 404 the page stops sending; `data-otel=""` never starts |

Strip the base path, drop any `X-Figaro-Edge` and `Remote-User` from the
browser, add your own edge secret, and set `Remote-User` from your sign-in. Pass
the browser's `Host` on unchanged: the gateway compares it with `Origin`. A CDN with path rules (these paths to an origin, the rest to storage) can do this;
so can any reverse proxy in front of a bucket. Check that it does not close a
quiet WebSocket.

Serving the page from one origin and the gateway from another is not supported.
It would need requests with cross-origin credentials in the page, CORS in the
gateway, `--origin` naming the page's origin, absolute addresses in the `#app`
attributes, and `connect-src` naming the gateway's host.

### Sign-in in front

The gateway has no sign-in of its own; it believes whoever holds the edge secret.
So the proxy in front of it must:

- sign the person in before any gateway path, and before `index.html` and
  `assets/` too if the page itself should be private;
- answer a signed-in GET of the page without a redirect, and a signed-out one
  with a redirect, a 401 or a 403: the page asks this way whether its session
  has ended;
- set `Remote-User` to the name the gateway was started with as `--admin`;
- keep the secret in a file the proxy reads, not in its config.

Any forward-auth proxy fits, for example Authelia or oauth2-proxy. The gateway
listens on a unix socket, or with `--port` on loopback TCP, where `--peer` names
the only address that may connect.
