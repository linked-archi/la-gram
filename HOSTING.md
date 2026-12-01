# Hosting la-gram

How to run la-gram for others: a web server that serves the app and its documentation, as
app.linked.archi does, a collaboration server for rooms, and la-gram-git as a merge driver on a
self-managed GitLab. For whoever hosts la-gram, so kept with the code rather than in the
[documentation site](https://app.linked.archi/la-gram/docs/), which is for people who use it. How
la-gram is released, and how app.linked.archi installs each release, is in [RELEASING.md](RELEASING.md).

## Contents

- [At a glance](#at-a-glance)
- [Hosting the web app](#hosting-the-web-app)
  - [What any server needs](#what-any-server-needs)
  - [app.linked.archi](#applinkedarchi)
  - [Caching](#caching)
  - [Content-Security-Policy](#content-security-policy)
  - [Compression](#compression)
  - [Collaboration behind TLS](#collaboration-behind-tls)
  - [Checked locally](#checked-locally)
- [Collaboration server](#collaboration-server)
  - [Run it](#run-it)
  - [Port](#port)
  - [Data directory](#data-directory)
  - [Room files](#room-files)
  - [HTTP API](#http-api)
  - [Security](#security)
  - [TLS in front of it](#tls-in-front-of-it)

## At a glance

la-gram-git in a model repository's CI, and its container image, are for the people who use them, so they are
in the documentation site: [la-gram-git in CI](https://app.linked.archi/la-gram/docs/reference/la-gram-git-ci/)
and [Container image](https://app.linked.archi/la-gram/docs/reference/container-image/). Setting la-gram-git up
as a merge driver on a self-managed GitLab's Gitaly is in
[packages/la-gram-git/docs/gitaly.md](packages/la-gram-git/docs/gitaly.md).

What la-gram needs from each:

- **The web app**: a static file server, with `.wasm` as `application/wasm` and `.ttl` as `text/turtle`,
  over HTTPS. Optionally `la-gram.config.json` beside `index.html`
  ([Deployment configuration file](https://app.linked.archi/la-gram/docs/reference/configuration/)).
- **Collaboration**: Node 22 or later and one open port, behind a TLS proxy for an HTTPS site. The server
  has no authentication.
- **Model repositories**: Node 20 or later and Git in CI, or la-gram-git's image; a token with
  Reporter and `api` on GitLab for the comment.

Try the pieces locally, from a la-gram checkout:

1. `npm ci`, then `npm run build:web && npm run docs:build`: the app and its documentation in `dist/web/`.
2. `python3 -m http.server 41238 --directory dist/web`, and open `http://127.0.0.1:41238/`.
3. In another terminal, `npm run collab`, and open the app with `?room=acme-review`: it joins the room on
   `ws://localhost:1234`.
4. `npm run build:cli`, then `node packages/la-gram-git/dist/la-gram-git.js check docs-site/examples`:
   *1 model file checked: all well.*

## Hosting the web app

la-gram's web app is a folder of static files: `npm run build:web` writes it to `dist/web/`, and each
release's workflow builds the same ([Releasing](RELEASING.md)). It needs no server
program, no database and no account system: any web server that serves files can host it. This section
says what that server has to do, and shows the rules app.linked.archi's server follows, as nginx
configuration with placeholders.

### What any server needs

| Need | Why |
|---|---|
| serve the folder's files, with `index.html` for the folder itself | the app is `index.html`, its scripts, its WebAssembly and its bundled metamodels; `third-party-licences.txt`, which *About la-gram* links to, holds the licences of the packages built into it |
| `.wasm` as `application/wasm` | the browser compiles the RDF store, Oxigraph, only from that type |
| `.ttl` as `text/turtle` | the bundled metamodels and the example model are Turtle; most servers do not know the extension |
| HTTPS | the app sends Git access tokens to Git hosts and models to collaborators: serve it over HTTPS, and collaboration over `wss:` ([below](#collaboration-behind-tls)) |
| `index.html` and the bundled metamodels revalidated on every load | they keep their names from one release to the next |

Everything else is optional: the cache rules for content-named files, compression and the security
headers below. The app works at any path; app.linked.archi serves it under `/la-gram/`.

**The deployment configuration** goes beside `index.html`: `<web-root>/la-gram/la-gram.config.json` on
the layout below ([Deployment configuration file](https://app.linked.archi/la-gram/docs/reference/configuration/#location)). A server
that answers a missing file with 404, or with its own HTML page, is fine either way.

**This version's page** is built into the app's folder too, as `v{version}/index.html`
(`v0.3.0/index.html`): what `https://app.linked.archi/la-gram/v0.3.0`, the address a model names the la-gram
version it was edited with by, resolves to ([Properties](https://app.linked.archi/la-gram/docs/guide/properties/#last-changed)). Keep the
pages of earlier versions when a new release replaces the app: app.linked.archi's server copies every
version's page into each release it serves.

**The documentation** is built into the app's folder, as `docs/` (`npm run docs:build` writes
`dist/web/docs/`), and is served from it: `/la-gram/docs/`. Link to it with the trailing slash. Its pages
need no rule of their own, and run under the policy [below](#content-security-policy). la-gram's own menu
links the published documentation, https://app.linked.archi/la-gram/docs/, wherever the app is installed:
an installation elsewhere may serve its copy, but need not.

To try a build locally, any static server does, for example Python's:

```sh
npm run build:web && npm run docs:build
python3 -m http.server 41238 --directory dist/web
```

`http://127.0.0.1:41238/` is then the app and `http://127.0.0.1:41238/docs/` the documentation, with
`.wasm` as `application/wasm` and `.ttl` as `text/turtle`.

### app.linked.archi

The server at app.linked.archi is nginx. The server installs each release itself, into a folder of its own,
and `la-gram/` is a link to it, swapped in one rename
([Installed by the server](RELEASING.md#installed-by-the-server)). Its rules:

- `/` sends visitors to `/la-gram/` with a **302**, a temporary redirect, and `/la-gram`, as people
  type it, to `/la-gram/` with a **301**, written relative so that it holds behind a proxy;
- under `/la-gram/`, each request is a file, a folder (with its `index.html`) or a **404**:
  `try_files $uri $uri/ =404`. There is no fallback to `index.html`: the app has one page;
- `.ttl` files are `text/turtle`, which nginx's own type list does not know;
- the desktop apps, in `/la-gram/downloads/`, are files like any other: a `.zip` is `application/zip`,
  `SHA256SUMS.txt` `text/plain`, and a `.tar.gz`, which nginx's type list does not name, the server's
  default type (`application/octet-stream` as nginx ships), so it downloads. Each is revalidated on
  every load, as everything not named by its content is, so a release's replace the last ones at once.
  The folder itself, `/la-gram/downloads/` (or without the slash), has no page and is not listed: it
  sends visitors to the documentation's [Download](https://app.linked.archi/la-gram/docs/getting-started/desktop/#download) section with a
  **302**, which links each platform's app;
- `/la-gram-alpha/` is the alpha — the next release as it is being made, published from each push to
  `main` ([The alpha](RELEASING.md#the-alpha)) — from the folder beside `la-gram/`,
  `la-gram-alpha/`, with the same rules as `/la-gram/`;
- anything else on the host is a 404.

As configuration, with placeholders: `<host>` for the server's name and `<web-root>` for the folder that
holds `la-gram/` and `la-gram-alpha/`. The TLS settings are your server's own, and are left out:

```nginx
server {
    listen 443 ssl;
    server_name <host>;
    root <web-root>;
    index index.html;
    charset utf-8;
    # TLS: your certificate and key, as the rest of your server has them.

    location = / {
        return 302 /la-gram/;
    }
    location = /la-gram {
        absolute_redirect off;
        return 301 /la-gram/;
    }
    location = /la-gram/downloads/ {
        absolute_redirect off;
        return 302 /la-gram/docs/getting-started/desktop/#download;
    }
    location = /la-gram/downloads {
        absolute_redirect off;
        return 302 /la-gram/docs/getting-started/desktop/#download;
    }
    location ^~ /la-gram/ {
        try_files $uri $uri/ =404;
        location ~ \.ttl$ {
            types {
                text/turtle ttl;
            }
            default_type text/plain;
            try_files $uri =404;
        }
    }
    location = /la-gram-alpha {
        absolute_redirect off;
        return 301 /la-gram-alpha/;
    }
    location ^~ /la-gram-alpha/ {
        try_files $uri $uri/ =404;
        location ~ \.ttl$ {
            types {
                text/turtle ttl;
            }
            default_type text/plain;
            try_files $uri =404;
        }
    }
    location / {
        return 404;
    }
}
```

What the live server answers, read with `curl`:

```console
$ curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://app.linked.archi/
302 https://app.linked.archi/la-gram/
$ curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://app.linked.archi/la-gram
301 https://app.linked.archi/la-gram/
```

**A folder without its trailing slash**, such as `/la-gram/docs`, matches `$uri/`, and nginx answers it
with a 301 to the same address with the slash, `/la-gram/docs/`. The redirect is absolute, built from
the request's host. The docs and the app link only to addresses with the slash. A server other than
nginx should do the same: a folder's page served at the address without the slash has its relative
links point one level too high, and shows unstyled.

### Caching

A release replaces `index.html` and the bundled metamodels under the same names, and names its scripts
and its WebAssembly by their content (`bundle.84052483.js`, `3af2f08a210aab7ebadd.wasm`). So:

| Files | `Cache-Control` | Why |
|---|---|---|
| everything, by default | **`no-cache`**: kept, but revalidated on every load | a release is there at the next reload |
| `*.<8 or more hex digits>.js` | `public, max-age=31536000, immutable` | the name changes with the content |
| `*.wasm` | `public, max-age=31536000, immutable` | the same |

The bundled metamodels are fetched with `?v=<digest of them all>`, which changes when any of them does,
so a browser never draws an old icon with a new build. The documentation's moved scripts are named
`inline.<16 hex>.js`, so the same rule caches them for a year. Its theme's `bundle.<8 hex>.min.js` does
not end in hex and `.js`, and is revalidated like the rest: correct, only a little slower.

```nginx
# In the http context, beside the server block.
map $uri $la_gram_cache_control {
    default                     "no-cache";
    "~\.[0-9a-f]{8,}\.js$"      "public, max-age=31536000, immutable";
    "~\.wasm$"                  "public, max-age=31536000, immutable";
}

# In the server block, with the other headers.
add_header Cache-Control $la_gram_cache_control always;
```

`map` names are shared by every site of an nginx server, so give yours a name no other site uses. The
quotes keep nginx from reading the braces of `{8,}` as its own.

### Content-Security-Policy

app.linked.archi sends this policy with every answer, the app's and the documentation's alike:

```text
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https: wss:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'
```

| Directive | What la-gram needs it for |
|---|---|
| `script-src 'self' 'wasm-unsafe-eval'` | its own scripts, and the WebAssembly of its RDF store. No inline script and no `eval`: the documentation's build moves its theme's inline scripts into files for this reason ([CSP hook](DEVELOPING.md#the-csp-hook)) |
| `style-src 'self' 'unsafe-inline'` | the components' inline styles |
| `img-src 'self' data: blob: https:` | pictures on elements, by address or as `data:`; metamodels' icons from meta.linked.archi |
| `connect-src 'self' https: wss:` | metamodels and the catalogue from meta.linked.archi, Git hosts' APIs, a collaboration server over `wss:` only |
| `worker-src 'self' blob:` | validation in a worker; the documentation's search |
| `font-src 'self' data:` | no web fonts from elsewhere |
| `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'self'` | no plug-ins, no base rewriting, framing by the site itself only |

With it, three more headers, by name: `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`
and `Referrer-Policy: strict-origin-when-cross-origin`.

```nginx
# In the server block. All the headers here and nowhere else: a location
# that adds a header of its own drops every one inherited from here.
add_header X-Content-Type-Options nosniff always;
add_header X-Frame-Options SAMEORIGIN always;
add_header Referrer-Policy strict-origin-when-cross-origin always;
add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https: wss:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'" always;
```

Read them from the server (other headers left out):

```console
$ curl -sI https://app.linked.archi/la-gram/
HTTP/2 200
content-type: text/html; charset=utf-8
…
x-content-type-options: nosniff
x-frame-options: SAMEORIGIN
referrer-policy: strict-origin-when-cross-origin
cache-control: no-cache
content-security-policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https: wss:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'
…
```

The desktop app has a policy of its own, which also allows `ws:` and servers on the computer
([Desktop app internals](https://app.linked.archi/la-gram/docs/reference/desktop/#content-security-policy)).

### Compression

nginx compresses HTML always; the types la-gram needs besides are listed. The WebAssembly and the
Turtle files gain most.

```nginx
gzip on;
gzip_vary on;
gzip_min_length 1024;
gzip_types text/plain text/css application/javascript application/json
           application/wasm text/turtle image/svg+xml;
```

`text/html` is left out of `gzip_types` on purpose: nginx compresses it anyway, and warns of a
duplicate when it is listed.

### Collaboration behind TLS

A page served over HTTPS may connect only to `wss:` servers, and the policy above allows only `wss:`.
The collaboration server speaks plain `ws:`, so run it behind a proxy that terminates TLS, and give its
address with [`?ws=`](https://app.linked.archi/la-gram/docs/reference/url-parameters/#ws):

```text
https://app.linked.archi/la-gram/?room=acme-review&ws=wss://collab.example.org
```

The proxy's part is in [Collaboration server](#tls-in-front-of-it).

### Checked locally

Every nginx snippet in this section, put together with `<host>` and `<web-root>` filled in and plain HTTP
in place of TLS, passes `nginx -t` with nginx 1.24 and serves a `dist/web` build as described: the
redirects, `try_files` (with the 301 for `/la-gram/docs`), the `.wasm` and `.ttl` types, the cache rule,
the headers and compression of both `.wasm` and `.ttl`.

## Collaboration server

la-gram's collaboration rooms need a server that holds each room's model and passes every change to the
others in the room ([Collaboration](https://app.linked.archi/la-gram/docs/guide/collaboration/)). It is `server/collab-server.mjs` in
la-gram's repository, a [Hocuspocus](https://tiptap.dev/docs/hocuspocus/introduction) WebSocket server
whose documents are RDF models. No release builds or deploys it: whoever wants rooms runs it.

> [!WARNING]
> **No authentication: run it only where you trust everyone who can reach it**
>
> The server checks no one. Anyone who can reach its port can join any room, read its model, change it
> or empty it, and its HTTP API lists every room and serves each model to any web page
> (`Access-Control-Allow-Origin: *`). It listens on every network interface of its machine. Run it on a
> machine and a network where everyone who can reach it may see and change every model, or put a proxy
> in front of it that admits only them.

### Run it

From a checkout of la-gram, after `npm ci`, with **Node 22** or later (Hocuspocus 4 needs it):

```console
$ PORT=41234 DATA_DIR=/tmp/la-gram-docs-rooms npm run collab

> la-gram@0.1.0 collab
> node server/collab-server.mjs

[la-gram collab] ws://localhost:41234  ·  rooms in /tmp/la-gram-docs-rooms
```

`npm run collab` is `node server/collab-server.mjs`; either runs it in the foreground until stopped
(Ctrl+C). There is nothing to build first: the server runs la-gram's own TypeScript, with the TypeScript
`npm ci` installs. Without the variables it listens on port **1234** and keeps rooms in `data/rooms/` of the
checkout, which is what the app's default `ws://localhost:1234` expects.

Then join a room from the app, with the server's address in [`ws`](https://app.linked.archi/la-gram/docs/reference/url-parameters/#ws):

```text
https://app.linked.archi/la-gram/?model=docs/examples/shop.ttl&room=acme-online-shop&ws=wss://collab.example.org&user=Jane%20Doe
```

The room was new, so the example model went into it, and the server wrote it to disk about a second and
a half later. Run as above, on this machine's own app build with `ws=ws://127.0.0.1:41234`, the room
`acme-online-shop` then held the model's 208 triples, and Jane Doe was the one person in it.

### Port

| Variable | Values | Default |
|---|---|---|
| `PORT` | the TCP port to listen on | **1234** |
| `HOCUSPOCUS_PORT` | the same, read when `PORT` is not set | — |

`PORT` wins when both are set. The WebSocket and the [HTTP API](#http-api) share the port.

```console
$ HOCUSPOCUS_PORT=41236 DATA_DIR=/tmp/la-gram-docs-rooms npm run collab
…
[la-gram collab] ws://localhost:41236  ·  rooms in /tmp/la-gram-docs-rooms
```

### Data directory

| Variable | Values | Default |
|---|---|---|
| `DATA_DIR` | a folder; made if missing | **`data/rooms/`** in the checkout, beside `server/` |

The folder holds every room's files ([below](#room-files)). Back it up to keep the rooms: the server
holds nothing else. A room whose files are there is loaded from them the first time someone opens it
after a restart, and that person gets the room's model.

The server restarted on the same folder, and the room opened again by another user,
`?room=acme-online-shop&user=Marcus%20Reid`, with no model of their own:

```console
$ PORT=41234 DATA_DIR=/tmp/la-gram-docs-rooms npm run collab
…
[la-gram collab] ws://localhost:41234  ·  rooms in /tmp/la-gram-docs-rooms
[la-gram collab] loaded "acme-online-shop" (208 triples)
```

### Room files

Each room is two files in the data directory, named after the room:

| File | Holds |
|---|---|
| `<room>.nt` | the room's model as N-Triples, one triple per line, sorted: **authoritative**, what the server loads |
| `<room>.trig` | the same model as *File › Save* writes it: TriG, in the model's [graphs](https://app.linked.archi/la-gram/docs/reference/file-formats/#graphs), for people and for Git |

- **Names:** every run of characters other than letters, digits, `.`, `_` and `-` becomes `_`, a leading
  `.` becomes `_`, and a name is cut at 120 characters.
- **When:** the server writes **1500 ms** after the edits settle, and at least every **10 000 ms** during a
  long burst of edits.
- **How:** each file is written to a temporary file and renamed into place, so a crash never leaves a
  half-written model.
- **As la-gram writes it:** the TriG is written by la-gram's own code, with the prefixes of the metamodels
  the model declares, which the server loads from those bundled with la-gram, never from the network; a
  metamodel la-gram does not bundle is left out, and its terms are written in full. Kept in Git, the file is
  as [`la-gram-git check`](https://app.linked.archi/la-gram/docs/reference/la-gram-git/#check) asks.
- **A `<room>.ttl` beside them** was written by an earlier version of the server, as a Turtle copy. The server
  no longer writes it, and it can be deleted.

```console
$ ls /tmp/la-gram-docs-rooms
acme-online-shop.nt
acme-online-shop.trig
$ wc -l < /tmp/la-gram-docs-rooms/acme-online-shop.nt
     208
```

The start of `acme-online-shop.trig`: its prefixes, its model graph, and one resource of its semantic graph:

```trig
@prefix arch: <https://meta.linked.archi/core#>.
@prefix arch-vis: <https://meta.linked.archi/core-vis#>.
@prefix skos: <http://www.w3.org/2004/02/skos/core#>.
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>.
@prefix xsd: <http://www.w3.org/2001/XMLSchema#>.
@prefix am4: <https://meta.linked.archi/archimate4/onto#>.
@prefix am4mm: <https://meta.linked.archi/archimate4/metamodel#>.
@prefix am4vp: <https://meta.linked.archi/archimate4/viewpoints#>.
@prefix m: <https://example.org/acme/shop/>.
@prefix mg: <https://example.org/acme/shop/graph/>.

mg:model {
m:model a arch:Model;
    skos:editorialNote "Gift wrapping is realized by nothing on purpose: …"@en;
    skos:prefLabel "Acme online shop"@en;
    arch:modelConformsToMetamodel am4mm:ArchiMate4
}
mg:semantic {
m:gift-wrapping a am4:Service;
    skos:prefLabel "Gift wrapping"@en;
    am4:serves m:customer;
    arch:inModel m:model;
    arch:inView m:view-service-realization.
```

The TriG file opens in la-gram with *File › Open…*, as any model file does.

### HTTP API

The same port answers plain HTTP, for tools that do not speak the collaboration protocol:

| Request | Answers |
|---|---|
| `GET /rooms` | the rooms, on disk and open now, as JSON: `{"rooms": […]}` |
| `GET /rooms/<room>.trig` | the room's model as TriG (`application/trig`), as its `.trig` file has it — live if the room is open, else from its files |
| `GET /rooms/<room>.ttl` | the same as Turtle (`text/turtle`), as la-gram writes Turtle |
| `GET /rooms/<room>.nt` | the same as N-Triples (`application/n-triples`) |

Every answer carries `Access-Control-Allow-Origin: *`. A room that does not exist answers 200 with an
empty model, an empty text.

```console
$ curl -s http://localhost:41234/rooms
{"rooms":["acme-online-shop"]}
$ curl -sI http://localhost:41234/rooms
HTTP/1.1 200 OK
Content-Type: application/json
Access-Control-Allow-Origin: *
…
$ curl -s http://localhost:41234/rooms/acme-online-shop.trig -o acme-online-shop.trig -w '%{http_code} %{content_type}\n'
200 application/trig; charset=utf-8
$ curl -s http://localhost:41234/rooms/acme-online-shop.ttl -o acme-online-shop.ttl -w '%{http_code} %{content_type}\n'
200 text/turtle; charset=utf-8
$ curl -s http://localhost:41234/rooms/acme-online-shop.nt -o acme-online-shop.nt -w '%{http_code} %{content_type}\n'
200 application/n-triples; charset=utf-8
```

### Security

What the server does not do, and what follows:

| It has | So |
|---|---|
| no authentication and no authorization | anyone who reaches the port can join, read, change or empty any room |
| `Access-Control-Allow-Origin: *` on its HTTP API | any web page a user opens can read every room's model through that user's browser |
| no TLS of its own | its traffic is readable on the network, and an HTTPS page cannot connect to it ([below](#tls-in-front-of-it)) |
| a listener on every interface | it is reachable from the network, not only from its machine |

Keep it on a machine and network where that is acceptable, such as a workshop's laptop or a team's
private network. To restrict who reaches it, put it behind a proxy that authenticates, or a firewall
that admits only your network. The app connects with a WebSocket and sends no credentials of its own.

Any site may read a room, here asked as a page on `https://example.com` would ask; the answer is the
room's whole model, its 208 triples as N-Triples (the last without a line end, so `wc -l` counts 207):

```console
$ curl -s -D - -o /dev/null -H 'Origin: https://example.com' http://localhost:41234/rooms/acme-online-shop.nt | grep -i access-control
Access-Control-Allow-Origin: *
$ curl -s http://localhost:41234/rooms/acme-online-shop.nt | wc -l
     207
```

### TLS in front of it

The app on app.linked.archi, or on any HTTPS site, connects only to `wss:` addresses. Put a proxy that
terminates TLS in front of the server, and pass the WebSocket upgrade on. With nginx, on a host name of
its own and with your TLS settings:

```nginx
server {
    listen 443 ssl;
    server_name <collab-host>;
    # TLS: your certificate and key, as the rest of your server has them.

    location / {
        proxy_pass http://127.0.0.1:1234;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 1h;
    }
}
```

Users then join with `?ws=wss://<collab-host>`. `proxy_read_timeout` keeps quiet connections open; the
default of 60 seconds would close an idle room's connection, which the app then reopens.

This snippet, with plain HTTP for the test, passed `nginx -t` with nginx 1.24, and through it the server
answered a WebSocket upgrade with `101 Switching Protocols` and `GET /rooms` with the room list.
