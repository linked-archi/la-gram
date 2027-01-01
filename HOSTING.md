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
  - [Port and address](#port-and-address)
  - [Data directory](#data-directory)
  - [Limits](#limits)
  - [Deleting a room](#deleting-a-room)
  - [Room files](#room-files)
  - [When a save fails](#when-a-save-fails)
  - [Rooms of earlier versions](#rooms-of-earlier-versions)
  - [Commands](#commands)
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
- **Collaboration**: Node 22 or later, or the server's container image, and one port, behind a TLS proxy for an
  HTTPS site. The server has no authentication. The larger the models are, the more memory it needs
  ([Limits](#limits)).
- **Model repositories**: Node 20 or later and Git in CI, or la-gram-git's image; a token with
  Reporter and `api` on GitLab for the comment.

Try the pieces locally, from a la-gram checkout:

1. `npm ci`, then `npm run build:web && npm run docs:build`: the app and its documentation in `dist/web/`.
2. `python3 -m http.server 41238 --directory dist/web`, and open `http://127.0.0.1:41238/`.
3. In another terminal, `npm run collab`, then choose *Share* in the app: it creates a room on
   `ws://localhost:1234`, and puts the room's id in the page's address once the server has saved it.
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

The server at app.linked.archi is nginx. The server installs each release itself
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
The collaboration server speaks plain `ws:`, so run it behind a proxy that terminates TLS, and name it in the
deployment configuration file, `la-gram.config.json`
([`rooms`](https://app.linked.archi/la-gram/docs/reference/configuration/#rooms)):

```json
{ "rooms": { "server": "wss://collab.example.org" } }
```

*Share* then creates rooms on that server, and the address of a room is the site's with `room` alone. Without the file,
or for another server, the address has to name the server with
[`?ws=`](https://app.linked.archi/la-gram/docs/reference/url-parameters/#ws):

```text
https://app.linked.archi/la-gram/?room=xddvyl5yt4vonrilnxg7mtj6du&ws=wss://collab.example.org
```

If neither names a server, *Share* tries `ws://localhost:1234`, and a dialog says that the browser does not let the page
connect to it.

The proxy's part is in [Collaboration server](#tls-in-front-of-it).

### Checked locally

Every nginx snippet in this section, put together with `<host>` and `<web-root>` filled in and plain HTTP
in place of TLS, passes `nginx -t` with nginx 1.24 and serves a `dist/web` build as described: the
redirects, `try_files` (with the 301 for `/la-gram/docs`), the `.wasm` and `.ttl` types, the cache rule,
the headers and compression of both `.wasm` and `.ttl`.

## Collaboration server

la-gram's collaboration rooms need a server that holds each room's model and passes every change to the
others in the room ([Collaboration](https://app.linked.archi/la-gram/docs/guide/collaboration/)). It is a
[Hocuspocus](https://tiptap.dev/docs/hocuspocus/introduction) WebSocket server whose documents are RDF
models. It is the npm package [`@linked.archi/rooms-server`](packages/rooms-server/README.md), and a container
image made from that package. Its source is `src/rooms/server/` in la-gram's repository. Whoever wants rooms runs a
server of their own. Programs other than la-gram join its rooms with
[`@linked.archi/rooms-client`](packages/rooms-client/README.md).

> [!WARNING]
> **No authentication: run it only where you trust everyone who can reach it**
>
> The server checks no one. Anyone who can reach its port can join any room, read its model, change it,
> empty it or delete the room, and its HTTP API lists every room and serves each model to any web page
> (`Access-Control-Allow-Origin: *`). A room's id is random, but it keeps no one out, because the list
> gives every id. By default the server listens on `127.0.0.1`, which only its own machine reaches. Let others
> reach it only where everyone who can reach it may see and change every model, or put a proxy in front of it that
> admits only them.

### Run it

With **Node 22** or later:

```console
$ PORT=41234 DATA_DIR=/tmp/la-gram-docs-rooms npx @linked.archi/rooms-server
[rooms-server] 0.1.0, protocol 2: ws://localhost:41234, rooms in /tmp/la-gram-docs-rooms
```

It runs in the foreground until stopped (Ctrl+C). Its first line gives the server's version and the number of its
protocol. la-gram has to speak the same protocol
([Which la-gram works with it](packages/rooms-server/README.md#which-la-gram-works-with-it)). Without the variables
it listens on port **1234**, which is what the app's default `ws://localhost:1234` expects, and keeps rooms in
`data/rooms/` of the folder where it was started.

For a server that runs all the time, take the container image, `ghcr.io/linked-archi/rooms-server`:

```sh
docker run --detach --name rooms --restart unless-stopped \
  --publish 127.0.0.1:1234:1234 --volume rooms:/data \
  ghcr.io/linked-archi/rooms-server:0
```

It keeps the rooms in the volume. The package's README explains the options, and has a Compose file, the backup and
the update ([Run it for a team](packages/rooms-server/README.md#run-it-for-a-team)).

From a checkout of la-gram, after `npm ci`, `npm run collab` runs the same program from la-gram's own TypeScript, so
there is nothing to build first. It keeps its rooms in `data/rooms/` of the checkout. In the examples below,
`npm run collab --` does the same as `npx @linked.archi/rooms-server`.

Then share a model from the app, with the server's address in
[`ws`](https://app.linked.archi/la-gram/docs/reference/url-parameters/#ws). A site of your own can name the server
[in its configuration file](#collaboration-behind-tls) instead:

```text
https://app.linked.archi/la-gram/?model=docs/examples/shop.ttl&ws=wss://collab.example.org&user=Jane%20Doe
```

Choose *Share*, and keep the name that *Share this model* offers, which is the model's: *Acme online shop*.
The app creates a room with that name and a new random id, and puts the model in it. The server saves the
room, and says so:

```console
[rooms-server] Room xddvyl5yt4vonrilnxg7mtj6du ("Acme online shop") created: generation 3aejqx3ytzfbolrt, 249 triples.
```

The app then adds `room=xddvyl5yt4vonrilnxg7mtj6du` to its own address. A click on the room's name in the
toolbar opens the room's menu, whose *Copy address* gives the address that others open to join the room:

```text
https://app.linked.archi/la-gram/?room=xddvyl5yt4vonrilnxg7mtj6du&ws=wss://collab.example.org
```

Run as above, on this machine's own app build with `ws=ws://127.0.0.1:41234`, the room held the model's 249
triples. Marcus Reid opened that address, with `&user=Marcus%20Reid`, and the two of them were in the room
with the same model.

### Port and address

| Variable | Values | Default |
|---|---|---|
| `PORT` | the TCP port to listen on | **1234** |
| `HOST` | the address to listen on: `127.0.0.1` for this machine alone, `0.0.0.0` for every network interface, or the address of one of them | **`127.0.0.1`** |

The WebSocket and the [HTTP API](#http-api) share the port. If another program uses it, the server says so and does
not start:

```console
$ PORT=41234 DATA_DIR=/tmp/la-gram-docs-port npx @linked.archi/rooms-server
[rooms-server] Port 41234 is already in use, so the server does not start. Stop the program that uses it, or set PORT to another port.
```

On macOS, two programs can have the same port when one of them listens on a single address and the other on every
network interface. The server then starts, but `ws://localhost` may lead to the other program. Set `PORT` to another
port.

With a `HOST` that a network reaches, the server says what that means:

```console
$ HOST=0.0.0.0 PORT=41236 DATA_DIR=/tmp/la-gram-docs-host npx @linked.archi/rooms-server
[rooms-server] 0.1.0, protocol 2: ws://localhost:41236, rooms in /tmp/la-gram-docs-host
[rooms-server] Whoever can reach this port can read and change every room, because the server checks nobody.
```

Some shells and tools set `HOST` themselves, to the machine's name. If the machine has no such address, the server does
not start:

```console
$ HOST=collab.example.org PORT=41236 DATA_DIR=/tmp/la-gram-docs-host npx @linked.archi/rooms-server
[rooms-server] This computer has no address collab.example.org, so the server does not start. Set HOST to 127.0.0.1 for this computer alone, or to 0.0.0.0 for every network interface.
```

A server from before la-gram 0.7.0 listened on every network interface, and it took its port from
`HOCUSPOCUS_PORT` too. If others connect to your server without a proxy on the same machine, set `HOST` when you move
to this version, or they no longer reach it.

### Data directory

| Variable | Values | Default |
|---|---|---|
| `DATA_DIR` | a folder; made if missing | **`data/rooms/`** in the folder where the server was started; with `npm run collab`, in the checkout; in the image, `/data/rooms` |

The folder holds a folder for each room ([below](#room-files)), and `.lock`. Once the server has moved the
rooms of an earlier version, it holds their old files in `legacy/` too
([Rooms of earlier versions](#rooms-of-earlier-versions)). Back it up to keep the rooms: the server holds
nothing else. After a restart, a room is loaded from its folder the first time someone
opens it, and that person gets the room's model.

Only one server at a time may use the folder. `.lock` names the process and the machine of the server that
uses it, and that server refreshes it every 10 seconds. A second server on the same folder stops at once,
and says why. Here `<host>` stands for the machine's name:

```console
$ PORT=41235 DATA_DIR=/tmp/la-gram-docs-rooms npx @linked.archi/rooms-server
[rooms-server] The data folder /tmp/la-gram-docs-rooms is in use by process 48922 on <host>.
$ echo $?
1
```

A server that crashed does not keep the folder. Its lock is taken over once it has not been refreshed for
30 seconds, and at once when the process it names is no longer running on this machine. A new container counts as
another machine, so after a container was killed, a new one on the same volume can start only once the 30 seconds are
over. Its restart policy tries until then.

Jane then renamed an element, and the server saved that as the room's revision 2. The model grew to 266
triples, because la-gram records in the model who made an edit and when. The server was stopped with
Ctrl+C and started again on the same folder, and Marcus Reid opened the room again,
`?room=xddvyl5yt4vonrilnxg7mtj6du&user=Marcus%20Reid`, with no model of their own:

```console
$ PORT=41234 DATA_DIR=/tmp/la-gram-docs-rooms npx @linked.archi/rooms-server
[rooms-server] 0.1.0, protocol 2: ws://localhost:41234, rooms in /tmp/la-gram-docs-rooms
[rooms-server] Room xddvyl5yt4vonrilnxg7mtj6du ("Acme online shop") loaded: revision 2 of generation 3aejqx3ytzfbolrt, 266 triples.
```

### Limits

| Variable | Values | Default |
|---|---|---|
| `MAX_TRIPLES` | the largest number of triples that the model of a room can have, a whole number from 1 | **100000** |
| `MAX_ROOMS` | the largest number of rooms on the server, a whole number from 1 | **no limit** |
| `DELETE_AFTER_DAYS` | the number of days after which the server deletes a room that nobody has changed, a whole number from 1 | **no room is deleted** |

When it starts, the server says which of them are set:

```console
$ MAX_TRIPLES=20000 MAX_ROOMS=1000 DELETE_AFTER_DAYS=14 PORT=41234 DATA_DIR=/tmp/la-gram-docs-limits npx @linked.archi/rooms-server
[rooms-server] 0.1.0, protocol 2: ws://localhost:41234, rooms in /tmp/la-gram-docs-limits
[rooms-server] The model of a room can have 20,000 triples at most. There can be 1,000 rooms at most. A room that nobody has changed for 14 days is deleted.
```

With a value that is not a whole number from 1, it does not start:

```console
$ MAX_TRIPLES=20,000 PORT=41234 DATA_DIR=/tmp/la-gram-docs-limits npx @linked.archi/rooms-server
[rooms-server] MAX_TRIPLES is "20,000", so the server does not start. Set MAX_TRIPLES to a whole number from 1, such as 20000.
```

**How large a model can be.** While somebody is in a room, the server has the room's whole model in its memory. A model
that does not fit there ends the server for everybody, so there is always a limit. A server that takes larger models
needs more memory ([How much memory it needs](packages/rooms-server/README.md#how-much-memory-it-needs)).

- **Sharing a model that is too large:** the server refuses it before the window sends it, and the window shows the
  server's words, such as *The model has 55,909 triples, and this server takes 20,000 at most.*
- **A room whose model grows too large** is not saved until the model is small enough again. Everybody in the room
  sees *not saved*, with the reason. Their changes still reach the others, and each window has the whole model. If
  everybody leaves before the room is saved again, it goes back to its last saved revision.
- **To take a larger model**, start the server again with a higher `MAX_TRIPLES`. The windows that are still open
  connect again by themselves and send their changes, and the server saves them.
- **A room that is too large already**, because the limit is lower now or the room is from an earlier version, opens
  as before. Its next change is saved once the model is small enough.
- **Bytes count too.** A model can have 500 bytes for each triple that the limit allows, and at least 1 MB. With a
  limit of 20,000 triples, that is 10 MB. A model without pictures has 150 to 230 bytes for each triple, so only a
  model with many pictures reaches this limit. A single message can have as many bytes, because a window sends the
  model of a new room in one message. If that message is too large, the window says *The model is larger than the
  server takes.*

Here the limit was 260 triples. Jane shared the example with its 249 triples, and renamed an element. That made it 266
triples, because la-gram also writes into the model who changed what, and when. Then she undid the change:

```console
$ MAX_TRIPLES=260 MAX_ROOMS=1 PORT=41234 DATA_DIR=/tmp/la-gram-docs-limits npx @linked.archi/rooms-server
[rooms-server] 0.1.0, protocol 2: ws://localhost:41234, rooms in /tmp/la-gram-docs-limits
[rooms-server] The model of a room can have 260 triples at most. There can be 1 room at most.
[rooms-server] Room fadamuii2tfvip6kod5qxa2sia ("Acme online shop") created: generation fx6mj3s3bk5c2w7f, 249 triples.
[rooms-server] Room fadamuii2tfvip6kod5qxa2sia is not saved. The model has 266 triples, and this server takes 260 at most. The server saves the room once the model is small enough.
[rooms-server] Room fadamuii2tfvip6kod5qxa2sia is saved again, as revision 2.
```

**How many rooms.** With `MAX_ROOMS`, the server refuses to create one room more. The window shows the server's words:
*This server takes 1,000 rooms at most, and it has that many now. It deletes a room that nobody has changed for 14 days,
so try again later.* On a server without `DELETE_AFTER_DAYS`, the second sentence is *Whoever runs the server can delete
a room, or allow more rooms.* People go on working in the rooms that are there, and can join them.

- **What counts as a room:** each folder in the data directory whose name is a room id, whether somebody is in the room
  or not, and each room that is being created. A folder that is left when a crash stops the creation of a room counts
  too.
- **To make place**, delete a room ([Commands](#commands)), or start the server again with a higher number.

**How long a room stays.** With `DELETE_AFTER_DAYS`, the server looks for old rooms when it starts, and then every hour.
It deletes a room whose last saved change is longer ago than that number of days, and logs each one. Here it was 31
December:

```console
$ grep saved /tmp/la-gram-docs-old/toubjwong7yeuafr4k42c6of7y/room.json
  "saved": "2026-12-11T14:15:11.917Z",
$ DELETE_AFTER_DAYS=14 PORT=41234 DATA_DIR=/tmp/la-gram-docs-old npx @linked.archi/rooms-server
[rooms-server] 0.1.0, protocol 2: ws://localhost:41234, rooms in /tmp/la-gram-docs-old
[rooms-server] A room that nobody has changed for 14 days is deleted.
[rooms-server] Room toubjwong7yeuafr4k42c6of7y ("Acme online shop") is deleted, because nobody has changed it for 14 days.
```

- **What is deleted:** the room's folder with everything in it, and the room's old files in `legacy/`, if the room is
  from an earlier version.
- **What counts as a change** is a new revision. `saved` in the room's `room.json` says when the last one was. To open
  the room, or to read it over HTTP, is no change. The days on which the server does not run count too. A room from an
  earlier version counts as changed when the server [moves it into a folder](#rooms-of-earlier-versions).
- **What stays:** a room that somebody is in, however old it is. A room whose `room.json` cannot be read stays as well,
  and the log names it at each search. So does a folder without a `room.json`, if it has a file in it that is not the
  server's, such as your notes.

> [!WARNING]
> **A deleted room does not come back**
>
> Only a copy of the data directory still has it
> ([Back up the rooms](packages/rooms-server/README.md#back-up-the-rooms)). Make such a copy before you set
> `DELETE_AFTER_DAYS` for a server that has rooms already, because the server deletes the old ones as soon as it has
> started.

### Deleting a room

A room is deleted in three ways:

| Who deletes it | How |
|---|---|
| somebody who is in the room | *Delete the room…* in the room's menu of la-gram, while the server runs ([Collaboration](https://app.linked.archi/la-gram/docs/guide/collaboration/#deleting)) |
| the server | by the room's age, with [`DELETE_AFTER_DAYS`](#limits) |
| you | with the command [`delete`](#commands), while the server is stopped |

Each way deletes the room's folder with everything in it, and the room's old files in `legacy/`, if the room is from
an earlier version. One setting says who can use the first way:

| Variable | Values | Default |
|---|---|---|
| `DELETABLE_BY` | who can delete a room while they are in it: `everybody` or `nobody` | **`everybody`** |

**Everybody or nobody.** The server checks no one, so it cannot let only some of the people in a room delete it.
Whoever is in a room can empty its model anyway, so by default they can also have the server delete the room. A person
who shared a model by mistake can then take it back without writing to you. With `DELETABLE_BY=nobody`, la-gram's menu
has no *Delete the room…*, and a room is deleted only by its age and by the command. If the variable is set, the server
says which it is when it starts: *Everybody who is in a room can delete it.* or *Nobody who is in a room can delete
it.* With any other value it does not start:

```console
$ DELETABLE_BY=no PORT=41234 DATA_DIR=/tmp/la-gram-docs-delete npx @linked.archi/rooms-server
[rooms-server] DELETABLE_BY is "no", so the server does not start. Set DELETABLE_BY to everybody or to nobody.
```

Here somebody shared a model of two triples, and then deleted the room:

```console
[rooms-server] Room vr4gcwojodwat4jdlcmr2o42jz ("Acme online shop") created: generation 2m4fczbub3en62et, 2 triples.
[rooms-server] Room vr4gcwojodwat4jdlcmr2o42jz is deleted, because somebody in it asked the server to delete it.
```

- **The files go first.** The server ends a save of the room that has begun, deletes the room's files, and only then
  tells the people in the room. The line in the log has the room's id alone. It has neither the room's name nor the
  person's, because the log is kept longer than the room.
- **Everybody in the room** is told who deleted it, by the name that this person shows in the room, and the server
  ends their connections. Each window keeps the model that it has, and offers to save it or to share it as a new room.
  A window with la-gram 0.7.0 does not know the message. It connects again, finds no room, and says *The server at …
  no longer has the room.*
- **If the server cannot delete the files**, the room goes on as it was. The person who asked reads why, for example
  *The server could not delete the room. The server's file system answered EACCES.* The log has `Room … is not
  deleted:` with the error. The server then saves what people changed in the meantime, also if everybody has left
  the room by then.
- **If an error follows after the room's `room.json` is deleted**, the room is deleted all the same, because a folder
  without a `room.json` is no room. The line in the log then goes on with `An error followed, so files of the room may
  be left in its folder:` and the error. Look for the folder with the room's id in the data directory, and delete it.
  With [`DELETE_AFTER_DAYS`](#limits), the server deletes such a folder by itself once it is that old.
- **Your copies still have the room.** If it has to be gone everywhere, delete its folder there too.
- **When somebody asks you to delete their room**, you need not stop the server. Open the room's address in la-gram,
  and choose *Delete the room…*.

### Room files

Each room is a folder in the data directory, named by the room's id:

| File | Holds |
|---|---|
| `room.json` | what the room is: its id, its name, when it was created, its generation and revision, when that revision was saved, and the Yjs state vector and the SHA-256 of `model.nt` and `state.yjs` as saved |
| `model.nt` | the room's model as N-Triples, one triple per line, sorted: **authoritative**, the model of record |
| `model.trig` | the same model as *File › Save* writes it: TriG, in the model's [graphs](https://app.linked.archi/la-gram/docs/reference/file-formats/#graphs), for people and for Git |
| `state.yjs` | the room's Yjs document. With it, a window that was in the room before a restart merges the edits it made meanwhile |

- **When:** the server saves a room **1500 ms** after its edits settle, and at least every **10 000 ms**
  during a long burst of edits. A save that would change nothing writes nothing. Each save that writes is
  the room's next *revision*, numbered from 1, and the server tells everyone in the room which revision it
  saved.
- **How:** each file is written to a temporary file, flushed to the disk and renamed into place, in this
  order: `state.yjs`, `model.nt`, `model.trig`, then `room.json`. A revision exists once its `room.json` is
  written. A crash or a full disk therefore leaves the last revision whole, or files that the server
  finishes as the next revision when it opens the room. A folder without `room.json` is a room whose
  creation did not finish. It is not listed, and its id can be created again.
- **As la-gram writes it:** the TriG is written by la-gram's own code, with the prefixes of the metamodels
  the model declares, which the server loads from those bundled with la-gram, never from the network; a
  metamodel la-gram does not bundle is left out, and its terms are written in full. Kept in Git, the file is
  as [`la-gram-git check`](https://app.linked.archi/la-gram/docs/reference/la-gram-git/#check) asks.
- **Generations:** `state.yjs` holds the Yjs history of the room's current *generation*. If `state.yjs` is
  missing, cannot be read, is incomplete or is older than `room.json`, or if `model.nt` was changed while
  the server was stopped, the server starts a new generation from `model.nt` when it opens the room, and
  logs why. It keeps the state of the generation that ends, when there is one, as `state.<generation>.yjs`.
  A window that was in the room before is told that the room was replaced. It joins the room again when the
  server had saved all its edits, and otherwise leaves the room with its edits. The commands `compact` and
  `restore` start a new generation too ([Commands](#commands)).
- **Damaged lines:** when `model.nt` is edited by hand, it can get a line that la-gram cannot read, such as a line
  cut short or one with an IRI like `https://example.org/discount-10%`, where the `%` is not part of an escape.
  The people in the room work with the rest of the model. The server keeps the line in the room. Each time it
  opens the room, it logs the line's text and the number that the line has in `model.nt` at that moment. The number
  changes when people edit the room, so look for the text. If there are more than five such lines, the server logs
  the first five and how many there are in all. While the room has such a line, its folder has no `model.trig`, and
  `GET /rooms/<id>.trig` and `.ttl` answer 500. To correct the line, stop the server, edit `model.nt` and start
  the server again. Some things have only one value, such as an element's name or the position of a box, and
  somebody in the room may have given that value again since. `model.nt` then has another line with the same subject
  and property. In that case, delete the damaged line instead of correcting it. Otherwise the model has two values,
  and two windows can show different ones.
- **Files of earlier versions:** earlier versions of the server named a room's files after the room, beside
  the folders. The server moves such a room into a folder when it starts
  ([Rooms of earlier versions](#rooms-of-earlier-versions)).

```console
$ ls -A /tmp/la-gram-docs-rooms
.lock
xddvyl5yt4vonrilnxg7mtj6du
$ ls /tmp/la-gram-docs-rooms/xddvyl5yt4vonrilnxg7mtj6du
model.nt
model.trig
room.json
state.yjs
$ cat /tmp/la-gram-docs-rooms/xddvyl5yt4vonrilnxg7mtj6du/room.json
{
  "format": 1,
  "id": "xddvyl5yt4vonrilnxg7mtj6du",
  "name": "Acme online shop",
  "created": "2026-12-28T09:07:33.622Z",
  "generation": "3aejqx3ytzfbolrt",
  "revision": 1,
  "saved": "2026-12-28T09:07:33.622Z",
  "stateVector": {
    "511030388": 151
  },
  "sha256": {
    "model.nt": "b321f1c1cd56e755ee78219071770871b413322895c3509a959f9949547bd0c0",
    "state.yjs": "8c67bb501b42dab68cacf229a964c0f5f3209f1e1431453662fb98f6dbec0173"
  }
}
$ wc -l < /tmp/la-gram-docs-rooms/xddvyl5yt4vonrilnxg7mtj6du/model.nt
     249
```

The start of `model.trig`: its prefixes, its model graph, and one resource of its semantic graph:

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
m:card-payment a am4:Service;
    skos:prefLabel "Card payment"@en;
    am4:qualifiedServing m:card-payment-serves-web-shop;
    am4:serves m:web-shop;
    arch:inModel m:model;
    arch:inView m:view-service-realization.
```

The TriG file opens in la-gram with *File › Open…*, as any model file does.

With the server stopped, `state.yjs` deleted, and the server started again, the next person to open the room
got it in a new generation:

```console
[rooms-server] Room xddvyl5yt4vonrilnxg7mtj6du: generation tcmdno4yef5oybrt starts from model.nt, because state.yjs is missing.
[rooms-server] Room xddvyl5yt4vonrilnxg7mtj6du ("Acme online shop") loaded: revision 1 of generation tcmdno4yef5oybrt, 266 triples, in a new generation.
```

Marcus's window had been in the room, with an edit the server never saw. It left the room with its model, and
said so: *Left the room — The room was replaced on the server, and your latest changes could not go into it.*
The dialog offers to save the model, to share it as a new room, or to join the room again without the edit
([Collaboration](https://app.linked.archi/la-gram/docs/guide/collaboration/#left-the-room)).

### When a save fails

When a save fails, on a full disk say, the server logs why, tells everyone in the room, and tries again 1
second later. It then waits twice as long after each failure, up to a minute, until the save succeeds. The
room stays in memory meanwhile, even when everyone has left it, so no edit is lost while the server runs.
The app's indicator says *not saved*
([Collaboration](https://app.linked.archi/la-gram/docs/guide/collaboration/#saving)), and
[`GET /rooms/<id>`](#http-api) says since when and why.

A room whose model has grown too large is not tried again and again, because only the people in it can make the model
smaller. The server saves it after the change that does so ([Limits](#limits)).

Stopping the server, with Ctrl+C or SIGTERM, saves every room first. While a room's save fails, the server
therefore does not stop until the save succeeds. Make room for it on the disk, or end the server with
SIGKILL, which loses the edits it has not saved. A room whose model is too large does not hold the server back.

Here the room's folder was made read-only while Jane renamed an element, then writable again:

```console
$ chmod a-w /tmp/la-gram-docs-rooms/xddvyl5yt4vonrilnxg7mtj6du
$ curl -s http://localhost:41234/rooms/xddvyl5yt4vonrilnxg7mtj6du | python3 -m json.tool
{
    "id": "xddvyl5yt4vonrilnxg7mtj6du",
    "name": "Acme online shop",
    "created": "2026-12-28T09:07:33.622Z",
    "generation": "3aejqx3ytzfbolrt",
    "revision": 1,
    "saved": "2026-12-28T09:07:33.622Z",
    "stateBytes": 44283,
    "saveFailed": {
        "since": "2026-12-28T09:07:38.785Z",
        "code": "EACCES"
    }
}
$ chmod u+w /tmp/la-gram-docs-rooms/xddvyl5yt4vonrilnxg7mtj6du
```

The server's log meanwhile:

```console
[rooms-server] Room xddvyl5yt4vonrilnxg7mtj6du could not be saved: EACCES: permission denied, open '/tmp/la-gram-docs-rooms/xddvyl5yt4vonrilnxg7mtj6du/state.yjs.tmp'. It is tried again in 1 s, and stays in memory until it is saved.
[rooms-server] Room xddvyl5yt4vonrilnxg7mtj6du could not be saved: EACCES: permission denied, open '/tmp/la-gram-docs-rooms/xddvyl5yt4vonrilnxg7mtj6du/state.yjs.tmp'. It is tried again in 2 s, and stays in memory until it is saved.
[rooms-server] Room xddvyl5yt4vonrilnxg7mtj6du is saved again, as revision 2.
```

### Rooms of earlier versions

Earlier versions of the server kept each room as files in the data directory, named after the room:
`<name>.nt`, its model, and `<name>.trig`, or `<name>.ttl` up to la-gram 0.4. In those file names, each run
of characters other than the letters a to z in either case, digits, `.`, `_` and `-` became `_`, and a name
was cut at 120 characters. An address named the room by its name, as `?room=acme-review`.

When the server starts on such a folder, it moves each of these rooms into a folder of its own before it
lets anyone in:

- The room gets a new random id, as every room has now, and is named after its files. Its model becomes
  revision 1 of a new generation.
- The room's old files go into `legacy/`, in the data directory, and `legacy/migrated.json` lists each room
  with its id.
- The server logs each room's new address. An address with a room's old name opens no room, so give each
  room's new address to the people who used it.

Everybody who uses the rooms needs la-gram 0.7.0 or later from then on. An earlier la-gram does not say that the
server refuses it. It shows the room as connected, but nothing that somebody changes there reaches the others. So
ask everybody to reload la-gram's page, or to update the desktop app, when you update the server.

Here the server started on a folder in the earlier versions' layout, with the rooms *Acme online shop* and
*acme-review*:

```console
$ ls -A /tmp/la-gram-docs-old-rooms
Acme_online_shop.nt
Acme_online_shop.trig
acme-review.nt
acme-review.trig
$ PORT=41234 DATA_DIR=/tmp/la-gram-docs-old-rooms npx @linked.archi/rooms-server
[rooms-server] Moved 2 rooms that an earlier version of the server kept in /tmp/la-gram-docs-old-rooms into folders, each with a new id. Their old files are in legacy/, and legacy/migrated.json lists them. An address with a room's old name opens no room, so give each room's new address to the people who used it:
[rooms-server]   Acme_online_shop: ?room=q5ndbdmz45cys6m6v7kulku37u  (several room names may have been saved as Acme_online_shop)
[rooms-server]   acme-review: ?room=civ47456lpgxs7zxjdhulgcgsy
[rooms-server] The earlier version saved names that differ only in characters a file name cannot hold, or after their 120th character, into one file. So a room marked so may hold the work of several rooms. Check it with the people who used it.
[rooms-server] 0.1.0, protocol 2: ws://localhost:41234, rooms in /tmp/la-gram-docs-old-rooms
```

So *acme-review* is now `?room=civ47456lpgxs7zxjdhulgcgsy`, on the same server. The folder afterwards:

```console
$ ls -A /tmp/la-gram-docs-old-rooms
.lock
civ47456lpgxs7zxjdhulgcgsy
legacy
q5ndbdmz45cys6m6v7kulku37u
$ ls /tmp/la-gram-docs-old-rooms/legacy
Acme_online_shop.nt
Acme_online_shop.trig
acme-review.nt
acme-review.trig
migrated.json
$ cat /tmp/la-gram-docs-old-rooms/legacy/migrated.json
{
  "format": 1,
  "rooms": [
    {
      "stem": "Acme_online_shop",
      "id": "q5ndbdmz45cys6m6v7kulku37u",
      "migrated": "2026-12-28T09:07:46.760Z",
      "triples": 249,
      "files": [
        "Acme_online_shop.nt",
        "Acme_online_shop.trig"
      ],
      "ambiguous": true
    },
    {
      "stem": "acme-review",
      "id": "civ47456lpgxs7zxjdhulgcgsy",
      "migrated": "2026-12-28T09:07:46.819Z",
      "triples": 249,
      "files": [
        "acme-review.nt",
        "acme-review.trig"
      ],
      "ambiguous": false
    }
  ]
}
```

| Field | Holds |
|---|---|
| `stem` | the name of the room's files in the earlier version, without their ending, which is the room's name now |
| `id` | the room's new id |
| `migrated` | when the room was moved |
| `triples` | the number of triples in the room's model |
| `files` | the room's old files, in `legacy/` |
| `ambiguous` | whether the files may hold the work of several rooms (below) |

- **Ambiguous:** the earlier version saved names that differ only in the characters it replaced, such as
  *Review One* and *Review_One*, into the same files, and names that differ only after their 120th
  character too. Each save replaced the files, so they hold the room that was saved last. A name with `_`,
  or of 120 characters, may be such a name, so the list marks it as `ambiguous`, and the log says so. Check
  such a room with the people who used it.
- **What stays:** a file that is not a room's, such as a `.trig` file without its `.nt`, stays where it is.
- **A file in the way:** if `legacy/` has a file of the same name already, from an earlier move, the room's
  files stay where they are, and the log says why. The server starts all the same, without that room. This
  happens when an earlier version of the server used the folder again after the move. Move one of the two
  files away, then start the server again or run `migrate` ([Commands](#commands)).
- **A move that stopped:** if a crash or a full disk stops the move of a room, the server finishes it the
  next time it starts, under the same id. Until the room's old files are all in `legacy/`,
  `legacy/migrating.json` holds the room's name and its id.

If a room cannot be moved, the server does not start, and says why. Here `legacy/` was read-only:

```console
$ PORT=41234 DATA_DIR=/tmp/la-gram-docs-stuck-rooms npx @linked.archi/rooms-server
[rooms-server] The rooms of an earlier version of the server could not be moved into folders, so the server does not start. EACCES: permission denied, open '/tmp/la-gram-docs-stuck-rooms/legacy/migrating.json.tmp'.
$ echo $?
1
```

With `legacy/` writable again, `migrate` moved the room without starting the server:

```console
$ DATA_DIR=/tmp/la-gram-docs-stuck-rooms npx @linked.archi/rooms-server migrate
Moved a room that an earlier version of the server kept in /tmp/la-gram-docs-stuck-rooms into a folder, with a new id. Its old files are in legacy/, and legacy/migrated.json lists it. An address with the room's old name opens no room, so give the room's new address to the people who used it:
  acme-review: ?room=dn3iuprwqnjufhqnqv2qozwh2a
```

### Commands

Given a command, the program works on the data directory instead of starting the server. `DATA_DIR` names the
directory, as it does for the server:

```console
$ npx @linked.archi/rooms-server help
Usage: rooms-server [command]

With no command, it starts the server that holds the rooms in which several people edit one la-gram model.

Commands that work on the folder with the rooms, while no server uses it:

  migrate                 move the rooms of earlier versions of the server into folders, as the server does
                          when it starts
  compact <id>            start a new generation of a room from its model, which makes its state.yjs small again
  restore <id> <folder>   put a room back from a copy of its folder, as a new generation
  delete <id>             delete a room, with everything that the server keeps of it

compact and restore are for a room that nobody has open.

Other commands:

  help                    print this text
  --version               print the version of rooms-server

Environment variables:

  PORT                    TCP port to listen on. Default: 1234
  HOST                    address to listen on. Default: 127.0.0.1, which only this computer reaches. 0.0.0.0 is
                          every network interface. The server checks nobody, so whoever reaches it can read and
                          change every room
  DATA_DIR                folder with the rooms. Default: data/rooms in the current folder
  MAX_TRIPLES             largest number of triples in the model of a room. Default: 100000
  MAX_ROOMS               largest number of rooms. Default: no limit
  DELETE_AFTER_DAYS       number of days after which a room that nobody has changed is deleted. Default: never
  DELETABLE_BY            who can delete a room while they are in it: everybody or nobody. Default: everybody
```

- **Stop the server first.** A command takes the directory's `.lock`, as a server does. While a server uses
  the directory, the command changes nothing, and says why:

  ```console
  $ DATA_DIR=/tmp/la-gram-docs-old-rooms npx @linked.archi/rooms-server compact q5ndbdmz45cys6m6v7kulku37u
  The data folder /tmp/la-gram-docs-old-rooms is in use by process 49433 on <host>. compact runs only while no server uses the folder.
  $ echo $?
  1
  ```

- **Exit codes:** 0 when the command did its work, 1 when it could not, with the reason, and 2 when the
  command or its arguments are wrong, with the usage.
- **In a container:** stop the server's container, and run the command in a second one on the same volume
  ([Commands](packages/rooms-server/README.md#commands) in the package's README).
- **A room that nobody has open:** `compact` and `restore` start a new generation of the room, as the server
  does when it has lost a room's history ([Room files](#room-files)). A window that was in the room joins
  the new generation by itself, unless it has edits that the server never saved. Then it leaves the room
  with them.

`compact` makes a room's `state.yjs` small again. The file holds the Yjs history of every edit of the
room's generation, so it grows as people edit, while `model.nt` stays the size of the model. `compact`
starts a new generation from `model.nt`: the same model, without the history. Here the web shop in the
room *Acme_online_shop* had been renamed 500 times, and then given its name *Web shop* back:

```console
$ wc -c < /tmp/la-gram-docs-old-rooms/q5ndbdmz45cys6m6v7kulku37u/model.nt
   39188
$ wc -c < /tmp/la-gram-docs-old-rooms/q5ndbdmz45cys6m6v7kulku37u/state.yjs
  107645
$ DATA_DIR=/tmp/la-gram-docs-old-rooms npx @linked.archi/rooms-server compact q5ndbdmz45cys6m6v7kulku37u
Room q5ndbdmz45cys6m6v7kulku37u: generation oi7vttclcygih27o starts from model.nt, because the room is compacted. The state of generation weivvfnwispowud6 is kept as state.weivvfnwispowud6.yjs.
Room q5ndbdmz45cys6m6v7kulku37u ("Acme_online_shop") is compacted. Its state.yjs has 44263 bytes, 107645 before.
$ ls /tmp/la-gram-docs-old-rooms/q5ndbdmz45cys6m6v7kulku37u
model.nt
model.trig
room.json
state.weivvfnwispowud6.yjs
state.yjs
```

As with every new generation, the state before is kept, as `state.<generation>.yjs`. Delete it when you no
longer need it.

`restore` puts a room back from a copy of its folder, as a new generation. A copy of the folder, such as a
backup of the data directory holds, is enough, because `restore` reads only the copy's `model.nt`, and its
`room.json` to check that the copy is of the same room. Here the same room's folder was copied, then its
model was emptied, as anyone in the room can do, and then restored from the copy:

```console
$ mkdir -p /tmp/la-gram-docs-backup && cp -R /tmp/la-gram-docs-old-rooms/q5ndbdmz45cys6m6v7kulku37u /tmp/la-gram-docs-backup/
$ wc -l < /tmp/la-gram-docs-old-rooms/q5ndbdmz45cys6m6v7kulku37u/model.nt
       0
$ DATA_DIR=/tmp/la-gram-docs-old-rooms npx @linked.archi/rooms-server restore q5ndbdmz45cys6m6v7kulku37u /tmp/la-gram-docs-backup/q5ndbdmz45cys6m6v7kulku37u
Room q5ndbdmz45cys6m6v7kulku37u: generation gr3nl4anc6wg7wpz starts from /tmp/la-gram-docs-backup/q5ndbdmz45cys6m6v7kulku37u/model.nt, because the room is restored from a copy. The state of generation oi7vttclcygih27o is kept as state.oi7vttclcygih27o.yjs.
Room q5ndbdmz45cys6m6v7kulku37u ("Acme_online_shop") is restored, with the 249 triples of /tmp/la-gram-docs-backup/q5ndbdmz45cys6m6v7kulku37u/model.nt.
$ wc -l < /tmp/la-gram-docs-old-rooms/q5ndbdmz45cys6m6v7kulku37u/model.nt
     249
```

- **The same room only:** `restore` refuses a copy whose `room.json` names another room.
- **The room keeps** its name and the time it was created.
- **A room whose folder is gone** is created again, under the name in the copy's `room.json`.
- **A copy put back by hand**, the whole folder in place of the room's, keeps the room's generation
  instead. A window that was in the room then puts back, when it joins again, the edits that it holds and
  the copy does not. That is how a room recovers from a lost disk. `restore` takes everyone back to the
  copy's model.

`delete` deletes a room: its folder with everything in it, and its old files in `legacy/`, if the room is from an
earlier version. It is for making place on a server with [`MAX_ROOMS`](#limits), and for a room that nobody can delete
from la-gram, because the server is set to `DELETABLE_BY=nobody` ([Deleting a room](#deleting-a-room)). Here it deleted
the room from the example in [Limits](#limits):

```console
$ DATA_DIR=/tmp/la-gram-docs-limits npx @linked.archi/rooms-server delete fadamuii2tfvip6kod5qxa2sia
Room fadamuii2tfvip6kod5qxa2sia ("Acme online shop") is deleted.
```

- **Your copies still have the room.** If it has to be gone everywhere, delete its folder there too.
- **A window that was in the room** still has the model. Once the server runs again, the window says that the server no
  longer has the room, and offers to create a new room with the model.

A command refuses an id that breaks the rule, such as a room's old name, before it reads anything:

```console
$ DATA_DIR=/tmp/la-gram-docs-old-rooms npx @linked.archi/rooms-server compact acme-review
"acme-review" is not a room id. A room's id has 16 to 64 lowercase letters, digits and hyphens.
$ echo $?
2
```

### HTTP API

The same port answers plain HTTP, for tools that do not speak the collaboration protocol. It answers from
the rooms' saved revisions. An edit therefore shows there once the room's next revision is saved, about 1.5
seconds after the edits settle:

| Request | Answers |
|---|---|
| `GET /rooms` | every room, as JSON: `{"rooms": […]}`, each with its `id`, `name`, `generation`, `revision`, `saved`, and `stateBytes`, the size of its `state.yjs` |
| `GET /rooms/<id>` | one room, as JSON: the same, with `created`, and `saveFailed`, which is `null` or says since when and why the room is not saved. It has a `message` if the people in the room can do something about it |
| `GET /rooms/<id>.trig` | the room's last saved revision as TriG (`application/trig`), as its `model.trig` has it |
| `GET /rooms/<id>.ttl` | the same as Turtle (`text/turtle`), as la-gram writes Turtle |
| `GET /rooms/<id>.nt` | the same as N-Triples (`application/n-triples`), as its `model.nt` has it |

- **ETag:** each answer with a model carries the SHA-256 of `model.nt` as its `ETag`, the same for the three
  formats. Asked again with that tag in `If-None-Match`, the server answers `304 Not Modified`, without the
  model, until the room's next revision.
- **404:** an id that no room has, or a value that is not a room's id, answers 404 with `{"error": …}`.
- Every answer carries `Access-Control-Allow-Origin: *`.

```console
$ curl -s http://localhost:41234/rooms
{"rooms":[{"id":"xddvyl5yt4vonrilnxg7mtj6du","name":"Acme online shop","generation":"3aejqx3ytzfbolrt","revision":1,"saved":"2026-12-28T09:07:33.622Z","stateBytes":44283}]}
$ curl -s http://localhost:41234/rooms/xddvyl5yt4vonrilnxg7mtj6du
{"id":"xddvyl5yt4vonrilnxg7mtj6du","name":"Acme online shop","created":"2026-12-28T09:07:33.622Z","generation":"3aejqx3ytzfbolrt","revision":1,"saved":"2026-12-28T09:07:33.622Z","stateBytes":44283,"saveFailed":null}
$ curl -s -D - -o /dev/null http://localhost:41234/rooms/xddvyl5yt4vonrilnxg7mtj6du.nt
HTTP/1.1 200 OK
Access-Control-Allow-Origin: *
Content-Type: application/n-triples; charset=utf-8
ETag: "b321f1c1cd56e755ee78219071770871b413322895c3509a959f9949547bd0c0"
…
$ curl -s -o /dev/null -w '%{http_code}\n' -H 'If-None-Match: "b321f1c1cd56e755ee78219071770871b413322895c3509a959f9949547bd0c0"' http://localhost:41234/rooms/xddvyl5yt4vonrilnxg7mtj6du.trig
304
$ curl -s http://localhost:41234/rooms/xddvyl5yt4vonrilnxg7mtj6du.trig -o shop.trig -w '%{http_code} %{content_type}\n'
200 application/trig; charset=utf-8
$ curl -s http://localhost:41234/rooms/xddvyl5yt4vonrilnxg7mtj6du.ttl -o shop.ttl -w '%{http_code} %{content_type}\n'
200 text/turtle; charset=utf-8
$ curl -s http://localhost:41234/rooms/xddvyl5yt4vonrilnxg7mtj6du.nt -o shop.nt -w '%{http_code} %{content_type}\n'
200 application/n-triples; charset=utf-8
$ curl -s -w '\n%{http_code}\n' http://localhost:41234/rooms/acme-review.nt
{"error":"No room with the id acme-review has been created."}
404
```

### Security

What the server does not do, and what follows:

| It has | So |
|---|---|
| no authentication and no authorization | anyone who reaches the port can join, read, change, empty or delete any room. [`DELETABLE_BY=nobody`](#deleting-a-room) takes the last of these away, and nothing else |
| room ids that are random, and listed by `GET /rooms` | an id cannot be guessed, but anyone who reaches the port can read every id, so an id keeps no one out |
| `Access-Control-Allow-Origin: *` on its HTTP API | any web page a user opens can read every room's model through that user's browser |
| no TLS of its own | its traffic is readable on the network, and an HTTPS page cannot connect to it ([below](#tls-in-front-of-it)) |
| a listener on this machine alone, unless `HOST` names another address | the network reaches it only when you decide so |
| no limit for the number of connections, and none for the number of rooms unless you set one | somebody can fill its memory or its disk on purpose. If many people reach it, set all three [limits](#limits), and let the proxy limit the connections from one address |

Give it a network only where that is acceptable, such as a workshop's or a team's private one. To restrict who
reaches it, put it behind a proxy that authenticates, or a firewall that admits only your network. The app connects
with a WebSocket and sends no credentials of its own.

Any site may read a room, here asked as a page on `https://example.com` would ask. The answer is the
room's whole model, its 249 triples as N-Triples, one to a line:

```console
$ curl -s -D - -o /dev/null -H 'Origin: https://example.com' http://localhost:41234/rooms/xddvyl5yt4vonrilnxg7mtj6du.nt | grep -i access-control
Access-Control-Allow-Origin: *
$ curl -s http://localhost:41234/rooms/xddvyl5yt4vonrilnxg7mtj6du.nt | wc -l
     249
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

Users then join with `?ws=wss://<collab-host>`, or without `ws` on a site whose configuration file names the server
([Collaboration behind TLS](#collaboration-behind-tls)). `proxy_read_timeout` keeps quiet connections open; the
default of 60 seconds would close an idle room's connection, which the app then reopens.

This snippet, with plain HTTP for the test, passed `nginx -t` with nginx 1.24, and through it the server
answered a WebSocket upgrade with `101 Switching Protocols` and `GET /rooms` with the room list.
