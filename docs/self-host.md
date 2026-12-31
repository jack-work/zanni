---
name: self-host
description: The page of figaro web taken alone, for somebody who has only this repository. Read to build it with node or with nix, to serve it behind your own proxy and sign-in, to set its options on #app, or to find out why it does not connect. Self-contained; the gateway and the daemon are other parts.
---

# figaro web on your own host: the page

This is one part of several. It reads on its own; the last heading names what is
wrong when a neighbour is missing. It holds for the release it lies in, so read it at
the tag you take. A line that says *read, not run* was taken from the code; all others
were run as they stand, the builds in empty containers with no ssh key.

## 1. What it is, and what it is not

A directory of about 80 static files: one `index.html`, scripts, sheets, fonts and
pictures. A browser loads it and talks to a **gateway** on the same origin, and the
gateway talks to a figaro daemon.

It is not a server, it has no sign-in, and there is no secret in it. It works for
nobody until something in front of it (a *proxy*) does three things: serves the
files, signs the person in, and passes a few paths on to a gateway.

The gateway is in [figaro-forms](https://github.com/jack-work/figaro-forms), the
daemon in [figaro](https://github.com/jack-work/figaro). Without either you can
still see the page run: the clone carries a stand-in, see heading 6.

## 2. Build and run

`TAG` is the release you want, the newest of
[the tags](https://github.com/jack-work/zanni/tags).

**With node alone.** Node 22.12 or newer (built with 24) and git. Everything else
comes from the npm registry or lies in the clone, figaro-forms too (`web/vendor`).

```sh
git clone --depth 1 --branch "$TAG" https://github.com/jack-work/zanni
cd zanni/web
npm ci
FIGCHAT_BASE=/chat/ npm run build
cd ..
node bin/figchat-bundle /srv/fig
(cd /srv/fig && sha256sum -c --quiet SHA256SUMS && echo complete)
```

The bundle is `/srv/fig`. `figchat-bundle` empties that directory first, so give it
one of its own.

**With nix.**

```sh
nix build "github:jack-work/zanni/$TAG#figchat-shell"
```

`result/` is the same bundle, for the base `/chat/`. As a flake input:
`inputs.zanni.url = "github:jack-work/zanni/TAG"`, then
`zanni.packages.${system}.figchat-shell`.

Every input of the flake is public, so nothing asks for a key.

There is nothing to run. For a new release build into a fresh directory, copy the
files with a hash in their name from the old one into it (`cp -n`), and swap the two:
a page that is open still asks for its parts by the old names.

## 3. What it listens on

Nothing. This is how the files must be reached:

| address | file | |
|---|---|---|
| `/chat/` | `index.html` | with the slash; redirect `/chat` to it |
| `/chat/assets/NAME` | every other file | one flat directory |
| `/chat/notify-worker.js` | `notify-worker.js` | only if you offer notifications |

`/chat/` is `FIGCHAT_BASE`, an absolute path with a slash at both ends, or `/` alone.
It is set when you build, and only the home screen app needs it (`start_url` and
`scope` of the web manifest); every other address in the page is relative to where the
page was loaded. The nix package always has `/chat/`.

Every file but `index.html`, `notify-worker.js`, `STATS.json`, `SHA256SUMS` and
`THIRD-PARTY.txt` has a hash of its content in its name (`name-XXXXXXXX.js`), so a
name never changes its content.

## 4. What it wants from whatever stands before it

### Addresses it calls

All are relative to the page and on its origin; another origin is not supported.
`ID` is 32 hex digits. Every request carries the browser's cookies for the site.

| address | method | what comes back | |
|---|---|---|---|
| `rpc` | WebSocket | JSON-RPC, text frames | **needed** |
| `./` | GET | the page itself; asked only when `rpc` fails, to learn whether the sign-in has ended | **needed** |
| `audio/ID` | WebSocket | speech of a reply as it is written | optional |
| `audio/key/...` | GET with `Range` | a stored clip, 200 or 206, 404 when there is none | optional |
| `stt/handsfree` | WebSocket | hands-free; a refusal hides it | optional |
| `attach` | POST, the file as body, its name in `X-Attach-Name` | 200 with JSON `{"id","kind","bytes","images"}`, else `{"error"}`; the page sends at most 10 MiB | optional |
| `picture/ID/...` | GET | an image kept in a conversation | optional |
| `notify/...` | GET, POST, DELETE | JSON; the first GET says 200 or 404 for there or not | optional |
| `otel/v1/traces`, `otel/v1/logs` | POST | anything; after 401, 403, 404 or 405 it stops asking | optional |

A query `session=...`, a header `X-Figchat-Session` and a `traceparent` come along;
they are for your logs and mean nothing else. An optional way that you do not have is
switched off in heading 5: left on, the page offers what then fails.

What the frames on `rpc`, `audio` and `stt` hold is the gateway's matter:
[its document](https://github.com/jack-work/figaro-forms/blob/main/docs/gateway.md).

Which gateway for what (figaro-forms). With an older one the page works and does
without:

| from | what the page can do then |
|---|---|
| v0.30.0 | show the pictures that a conversation holds (`picture/ID/...`) |
| v0.31.0, with figaro 0.107 behind it | send a message again by itself when the line broke, and never twice. Without it, or with an older figaro, the words come back into the message box with "Not sent", also when the message had arrived: look before you send it again |

### Headers

On `/chat/`, with your own host in `connect-src`:

```
Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; media-src 'self' blob:; connect-src 'self' wss://fig.example.org; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
Permissions-Policy: microphone=(self)
Referrer-Policy: no-referrer
Cache-Control: private, no-cache
```

`Permissions-Policy` is for hands-free. If you change `index.html`, add no script and
no style to it: the policy forbids both.

- Files with a hash in the name: `Cache-Control: private, max-age=31536000, immutable`,
  but not on a 404.
- The others: `private, no-cache`.
- `.webmanifest`: `Content-Type: application/manifest+json`.

### The websocket

- Pass the upgrade on, do not buffer, and do not close a quiet connection.
- Pass the browser's `Host` on as it came. The gateway compares it with `Origin` and
  refuses when they differ.
- Take `/chat` off the path: `/chat/rpc` is `/rpc` at the gateway.
- Set `Remote-User` (who signed in) and `X-Figaro-Edge` (the secret you share with the
  gateway) yourself, over whatever the browser sent. Whoever can send his own is that
  person.

### What a refusal does to the page

| your proxy answers | the page |
|---|---|
| 401, 403 or a redirect on `rpc` **and** on `./` | "Signed out: sign in again", with Reload |
| the same on `rpc`, but 200 on `./` | "Reconnecting", for ever: it takes this for a broken line |
| 502 or nothing on `rpc` | "Reconnecting", and it connects by itself when the gateway is back |
| a redirect when the page is loaded | the browser follows it, so the person signs in and comes back |

So the sign-in must cover the page and the gateway's paths alike. Use one with a
cookie: Safari sends no password of HTTP basic authentication with a websocket (tried
in WebKit), so with basic authentication the page connects in Chromium and stays on
"Reconnecting" in Safari.

## 5. Options

They are attributes of `<div id="app" ...>` in `index.html`. Change them in the built
file, or let the proxy write them. *Absent* is what happens without the attribute,
*empty* what `name=""` does.

| attribute | shipped | absent | empty | what it is |
|---|---|---|---|---|
| `data-store` | absent | `local` | `local` | the name of your store, **set it**; the same as the gateway's `--store` |
| `data-endpoint` | `rpc` | `rpc` | `rpc` | the websocket |
| `data-audio` | `audio` | `audio` | no speech, no hands-free | speech |
| `data-stt` | `stt` | `stt` | no hands-free | hands-free, at `stt/handsfree` |
| `data-attach` | `attach` | `attach` | no clip beside the message | files |
| `data-file` | absent | a link stays a link | the same | full address of your file site; a link to a png, jpg, gif or webp there gets a thumbnail, asked of the page's own `file/<path>?size=`, behind the page's sign-in |
| `data-picture` | `picture` | `picture` | a picture is a word in the text | pictures in the conversation |
| `data-otel` | `otel` | `otel` | nothing is sent | base of the page's own traces and logs (OTLP, JSON) |
| `data-notify` | `notify/` | no notifications | no notifications | the sender of notifications |
| `data-order` | absent | Order is there | Order is there | `off`: no Order, the tree of roles and work orders; its address leads to the chat |
| `data-person` | absent | no Comment, Claim and the like | the same | Order: the name under which its reader acts on work orders |
| `data-environment` | absent | told from the host's name | the same | `dev` or `prod`, a word in the traces |
| `data-mark` | absent | the figaro head | the same | address of the picture at the head of the drawer |
| `data-signout` | absent | no Sign out | the same | full address of your sign-in's sign-out page; the page opens it with `?rd=` and its own address |
| `data-answer` | absent | no answering | no answering | Order: where an answer to a question is posted |
| `data-questions` | absent | no "Waits for you" | the same | the name of the person whose open questions stand on top of the list; the page looks for the form `august waits <name>`. Needs Order, and `data-answer` to answer them there |
| `data-place` | absent | kept on the device | kept on the device | Order: where the places of moved cards are posted |
| `data-move` | absent | no hanging | no hanging | Order: where a new parent of a work order is posted |

A host with a gateway and nothing more:

```sh
sed -i -E \
  -e 's/<div id="app"/<div id="app" data-store="home" data-order="off"/' \
  -e 's/data-(audio|stt|attach|picture|otel|notify)="[^"]*"/data-\1=""/g' \
  /srv/fig/index.html
```

`SHA256SUMS` no longer fits `index.html` after that. Leave an attribute as it is when
your gateway has the way.

**When the store's name is not the gateway's:** the conversation works, since `rpc`
carries no store. Speech and hands-free do not: their addresses name the store, and the
gateway refuses one that it does not serve (*read, not run*). An address with a third
name in it (`/chat/#/other/ID`, an old bookmark) says "No such store: other".

## 6. An example without NixOS, and how you see that it works

Caddy, the bundle in `/srv/fig`, a gateway on `127.0.0.1:9000`. This one is for a trial
on your own machine at `http://localhost:8080`, with a password instead of a sign-in:

```caddyfile
http://localhost:8080 {
	encode zstd gzip
	redir /chat /chat/

	handle /chat/* {
		basic_auth {
			alice PASSWORD_HASH
		}

		handle /chat/ {
			root * /srv/fig
			rewrite * /index.html
			header Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; media-src 'self' blob:; connect-src 'self' ws://localhost:8080; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
			header Permissions-Policy "microphone=(self)"
			header Referrer-Policy "no-referrer"
			header Cache-Control "private, no-cache"
			file_server
		}

		handle_path /chat/assets/* {
			root * /srv/fig
			@hashed {
				file
				not path /index.html /STATS.json /SHA256SUMS /THIRD-PARTY.txt /notify-worker.js
			}
			header Cache-Control "private, no-cache"
			header @hashed >Cache-Control "private, max-age=31536000, immutable"
			header *.webmanifest Content-Type application/manifest+json
			header X-Content-Type-Options nosniff
			file_server
		}

		@gateway path /chat/rpc /chat/audio/* /chat/stt/* /chat/attach /chat/picture/*
		handle @gateway {
			uri strip_prefix /chat
			reverse_proxy 127.0.0.1:9000 {
				flush_interval -1
				header_up -Authorization
				header_up Remote-User {http.auth.user.id}
				header_up X-Figaro-Edge {file./etc/caddy/edge-secret}
			}
		}

		handle {
			respond 404
		}
	}
}
```

`caddy hash-password` prints the hash. The secret is 64 hex digits, the same file the
gateway reads:

```sh
head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' > /etc/caddy/edge-secret
```

**For a real host** change three things. The first line becomes `fig.example.org {`
(Caddy fetches the certificate), `ws://localhost:8080` becomes
`wss://fig.example.org`, and the password gives way to your sign-in: put this in the
place of `basic_auth { ... }`, with the address of your forward-auth service, and
take the line `header_up Remote-User ...` out.

```caddyfile
		forward_auth 127.0.0.1:9091 {
			uri /auth
			copy_headers Remote-User
		}
```

It must answer 200 with the header `Remote-User: alice` for somebody signed in, and a
redirect or 401 for everybody else. A `Remote-User` that the browser sends is thrown
away (tried with Caddy 2.11, also when the service names nobody). The certificate and
the real host name were not run here; the rest was, with a stand-in for the service.

**No gateway yet?** The clone has a stand-in with made-up conversations. It prints
the port it took; put that in the place of 9000 and keep the address
`http://localhost`:

```sh
node test/figchat-server.js /srv/fig
```

It asks for no secret and checks no name: never put it on a network. Its speech is a
test tone at best.

### Step by step

```sh
B=http://localhost:8080; U='alice:PASSWORD'

curl -s -o /dev/null -w '%{http_code}\n' $B/chat/
# 401 (a redirect, with a real sign-in): nobody gets in without a name

curl -s -u "$U" -D - -o /dev/null $B/chat | grep -i location
# Location: /chat/

curl -s -u "$U" -D - -o /dev/null $B/chat/
# 200, text/html, and the four headers of heading 4

F=$(curl -s -u "$U" $B/chat/ | grep -o 'assets/index-[^"]*\.js')
curl -s -u "$U" -D - -o /dev/null "$B/chat/$F"
# 200, text/javascript, max-age=31536000, immutable

curl -s -u "$U" -i -N --max-time 2 "$B/chat/rpc" -H "Origin: $B" \
  -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
  -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' | head -1
# HTTP/1.1 101 Switching Protocols: the way to the gateway is open
```

Then open `/chat/` in a browser. When it is well the page makes a new conversation and
the message box takes words. With an address that names one
(`/chat/#/STORE/ID`) it opens that one.

### What is seen, and what is wrong

| what is seen | what is wrong |
|---|---|
| a blank page, 404 for `assets/...` in the browser's console | the files do not lie under `/chat/assets/` |
| "Reconnecting", 502 in the console | the gateway is down, or it hung up: the secret, the name in `Remote-User`, or a `Host` that the proxy changed |
| "Reconnecting", 401 or 403 in the console | the sign-in covers `rpc` in another way than the page |
| "Reconnecting" in Safari alone | HTTP basic authentication |
| "No such store" | the address names a store that is not `data-store` |
| no Voice in the drawer, no clip, no Order | the attribute is empty or `off` |
| the clip is there, a file fails with "HTTP 404" | `attach` is not passed on; pass it or empty `data-attach` |
| the home screen app opens a wrong address | built with another `FIGCHAT_BASE` |
| an old page after a new release | `index.html` is cached: it needs `no-cache` |

More on the page's inside: [fig-web-architecture.md](fig-web-architecture.md) and
[figchat.md](figchat.md).
