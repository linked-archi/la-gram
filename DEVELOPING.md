# Developing la-gram

How la-gram is built, tested and documented: for whoever changes la-gram,
so kept with the code rather than in the [documentation site](https://app.linked.archi/la-gram/docs/),
which is for people who use it. Releasing is in [RELEASING.md](RELEASING.md), hosting in
[HOSTING.md](HOSTING.md).

## Contents

- [Layers](#layers)
- [The data model](#the-data-model)
- [Where to start](#where-to-start)
- [Building](#building)
  - [Requirements](#requirements)
  - [npm scripts](#npm-scripts)
  - [Build switches](#build-switches)
  - [Outputs](#outputs)
  - [Environment for Electron](#environment-for-electron)
- [Testing and benchmarks](#testing-and-benchmarks)
  - [npm run typecheck](#npm-run-typecheck)
  - [npm test](#npm-test)
  - [npm run test:browser](#npm-run-testbrowser)
  - [npm run test:browser:parts](#npm-run-testbrowserparts)
  - [Chrome](#chrome)
  - [The rooms packages](#the-rooms-packages)
  - [npm run bench](#npm-run-bench)
  - [npm run bench:model](#npm-run-benchmodel)
  - [The merge benchmark](#the-merge-benchmark)
- [Bundled metamodels and icons](#bundled-metamodels-and-icons)
  - [Updating the snapshot](#updating-the-snapshot)
  - [npm run icons](#npm-run-icons)
- [Writing the documentation](#writing-the-documentation)
  - [Commands](#commands)
  - [Writing rules](#writing-rules)
  - [Screenshots](#screenshots)
  - [The example model](#the-example-model)
  - [The CSP hook](#the-csp-hook)
  - [The logo](#the-logo)
  - [What the site leaves out](#what-the-site-leaves-out)
  - [Upgrading the toolchain](#upgrading-the-toolchain)
- [Documents in the repository](#documents-in-the-repository)
  - [Reading them in order](#reading-them-in-order)
- [la-gram-git's container image](#la-gram-gits-container-image)
  - [Building it](#building-it)
  - [Build arguments](#build-arguments)
- [The room server's container image](#the-room-servers-container-image)


la-gram is a TypeScript application: one source tree, built by webpack into the web app, the desktop
app, la-gram-git and the room server. Its model of record is an RDF store; everything else is a view of it.
And it has no code for any one modelling language: the palette, the relationship rules, the notation, the
viewpoints, validation and the model questions all come from the metamodel documents it loads.

| Section | Covers |
|---|---|
| [Building](#building) | the npm scripts, build switches and outputs |
| [Testing and benchmarks](#testing-and-benchmarks) | the type check, unit tests, browser suite and benchmarks |
| [Bundled metamodels and icons](#bundled-metamodels-and-icons) | updating the kernel’s pinned semantic assets, and rendering the icons |
| [Writing the documentation](#writing-the-documentation) | the documentation site: its toolchain, rules and example model |
| [Documents in the repository](#documents-in-the-repository) | the documents kept with the code, and how current each is |
| [la-gram-git's container image](#la-gram-gits-container-image) | building la-gram-git's image yourself |
| [The room server's container image](#the-room-servers-container-image) | building the room server's image yourself, and checking it |

## Layers

From the platform up to the UI; `createApp`, in `src/app.ts`, puts them together.

```text
Platform (web | Electron)  →  RDF engine  →  Metamodel manager  →  Model manager  →  Import/Export  →  UI
src/platform/                 @linked.archi/kernel/rdf-engine/  @linked.archi/kernel/metamodel-manager/  @linked.archi/kernel/model-manager/  src/import-export/  src/ui/
```

| Layer | Does |
|---|---|
| **Entry**, `src/index.ts` | reads the [URL parameters](https://app.linked.archi/la-gram/docs/reference/url-parameters/), starts reading the [deployment configuration](https://app.linked.archi/la-gram/docs/reference/configuration/), creates the app and mounts the UI, opens `?model=`, starts collaboration, registers the switchable modules and starts those that are on, and guards unsaved changes |
| **Platform**, `src/platform/` | what differs between the browser and the desktop: files, secrets |
| **RDF engine**, `@linked.archi/kernel/rdf-engine/` | the store: Oxigraph, compiled to WebAssembly, under an observable wrapper that undo and collaboration listen to; SHACL validation, the SPARQL-based constraints (run with Oxigraph) and the relationship tables, in a Web Worker, 300 ms after the last change |
| **Metamodel manager**, `@linked.archi/kernel/metamodel-manager/` | where metamodel documents come from (uploaded, bundled, published, in the [`assets`](https://app.linked.archi/la-gram/docs/reference/url-parameters/#assets) order), the manifest-driven loader that follows `arch:*` references and `owl:imports`, the DCAT catalogue, the palette, notation lookup, viewpoints, taxonomy and the type guide |
| **Model manager**, `@linked.archi/kernel/model-manager/` | the session (the model and its open view), namespaces and IRIs, elements, relationships, views and folders, appearance and label expressions, names and pictures per presentation, derived relationships, model questions, diff and merge, and the History checkpoints in IndexedDB |
| **Import/Export**, `src/import-export/`, `src/csv/` | the ArchiMate exchange import and export, and image export; a catalog saved as a CSV file, and such a file imported into a catalog, in `src/csv/`; complete RDF [model files](https://app.linked.archi/la-gram/docs/reference/file-formats/) are read and written by `@linked.archi/kernel/import-export/model-io.js` |
| **UI**, `src/ui/` | Lit web components in an `<app-shell>`; `mount-ui.ts` wires each panel to the app: panels emit events, `mount-ui` acts on them. It shows, hides, folds and maximizes a panel through the `Workbench` (`workbench.ts`), by the panel's id, and hears its changes; how the panels are laid out is the shell's alone: one dock, made with dockview, which only `src/ui/dock/` imports. The shell's colours are CSS variables on `<app-shell>`, which the panels inherit: `--la-accent`, `--la-line`, `--la-surface`, `--la-tab-row`, `--la-tab-row-hover`, `--la-text`, `--la-text-muted`. The canvas is diagram-js, with la-gram's own modules for rendering, rules, modelling, the context pad, popup menus, label editing and line docking |
| **Modules**, `src/modules.ts` | the parts that can be switched off; Git storage, `src/git/`, is loaded into a chunk of its own when it starts, and a build can leave it out |
| **Collaboration**, `src/rooms/`, `src/collab/` | the store's model mirrored into a Yjs document: one entry for each unit of the model that the kernel's `rdf-engine/model-units.ts` finds, such as a node's bounds or a relationship's connection, so that two changes of one unit made at once end as one of them, and one entry for each other triple; presence (name, colour, open view, selection) over Hocuspocus. `src/rooms/client/` is the room client: it joins a room with a kernel store alone and imports nothing from the app. Its `index.ts` is the module of the npm package `@linked.archi/rooms-client`, and la-gram's window takes rooms from that module alone, so that la-gram runs on what other programs get. `src/rooms/server/` is the [server](HOSTING.md#collaboration-server). Its program is `bin.ts`: the command `rooms-server` of the npm package `@linked.archi/rooms-server`, and what `server/collab-server.mjs` starts from the source in a checkout. A client connects with a token that says whether it creates a room or joins one, and the server refuses it with a code when it cannot do that. `blocked-server.ts` in the room client finds out when the browser does not let the page connect to the server at all, which the provider does not report. The client then leaves the room with a code of its own. `storage.ts` keeps each room in a folder named by its id, written so that a crash or a full disk leaves a whole revision, and the server tells every client which revision it saved, or that the save failed. From that, and from what the server has acknowledged, the room client says how far its own changes have got: saved, sent to the server, or waiting in the client. `collisions.ts` in the room client settles what two clients changed at the same moment: a deletion stands and takes what the other person did to the deleted thing with it, and a relationship's lines are drawn between the elements that it connects. One of the two clients does this, the one that receives the other's change while the server is not known to hold its own. The server therefore passes each change on by itself and to its sender too (Hocuspocus's `flushDelay: false`), so that a client reads from what comes back how far its own changes have got. The canvas writes one gesture as several changes of the store, a reconnection as six, so the room client sends everything that the store changes in one run of the program as one change (`gatherChanges` of `rdf-yjs-binding.ts`). The others then get a gesture whole, and the client that settles compares whole gestures. `room-snapshot.ts` writes each room's model as la-gram saves a model, and `data-lock.ts` keeps a second process off the data folder. `migration.ts` moves the rooms of earlier versions, which were files named after the room, into folders when the server starts, and `commands.ts` holds the commands that `rooms-server` runs on the data folder while no server uses it: `migrate`, `compact`, `restore` and `delete`. `limits.ts` says how large a model the server takes, how many rooms there can be, for how many days the server keeps a room that nobody changes and who can delete a room while they are in it, and it has the sentences that tell people so. `src/rooms/protocol.ts` holds what the client and the server must agree on, such as the names of the shared maps, the token and the messages, and is the one module that both of them import. `src/rooms/__tests__/room-boundary.test.ts` checks these imports, and that no other module declares the protocol's values again. `src/collab/start.ts` connects the room client to la-gram's window: the address bar, *Share*, the toolbar's indicator and the room's menu under it (*Room details…*, *Copy address*, *Leave the room*, *Delete the room…*), the name that the others see for the person, the highlights on the canvas, and the locks. A lock is what another person in the room has selected. `src/ui/locks.ts` holds the one check that every action asks before it moves, resizes, deletes, re-routes or retypes something, with what the action takes along, and the sentence that refuses the action; `src/ui/canvas/canvas-locks.ts` puts the check into diagram-js's rules and drags, and `mount-ui.ts` asks it for what the window does outside the canvas. `room-model.ts` beside `start.ts` takes the room's model as it is when the window joins, loads the metamodels that the model declares, and follows what the others in the room change. `join-cover.ts` covers the window until it has the room's model. `room-state.ts` puts the state of the room and of the person's changes into the words that the indicator and *Room details…* show, and says when the room may lose changes of the window, which is when la-gram asks before the window closes or leaves the room. `collision-words.ts` writes the message for a person whose change was lost to a change that somebody else made at the same moment, and for a drag that the canvas ended because somebody else deleted what it held |
| **CLI**, `src/cli/` | [la-gram-git](https://app.linked.archi/la-gram/docs/reference/la-gram-git/): the same `createApp` in Node, offline, with validation inline, one app per file |
| **Desktop**, `src/electron-main.ts`, `src/electron-preload.ts` | the Electron window, its `app://` scheme and policy, and the bridge ([Desktop app internals](https://app.linked.archi/la-gram/docs/reference/desktop/)) |

## The data model

- **The model is the store's default graph.** Each metamodel document loaded is a named graph of its own,
  named by its ontology IRI, so a model never mixes with its metamodel.
- **Membership and conformance** are statements: `arch:inModel`, `arch:inView`,
  `arch:modelConformsToMetamodel`, `arch:viewConformsToViewpoint`.
- **Relationships** are written twice: the plain triple, and a relationship resource with `arch:source`
  and `arch:target`, linked by `rdf:reifies` (RDF 1.2).
- **Geometry** is RDF too: `arch-vis:ArchNode` and `arch-vis:Link`, with IRI-named list cells, no blank
  nodes.
- **At rest**, a format with graphs splits the model into `{ns}graph/model`, `{ns}graph/semantic` and
  `{ns}graph/views`, plus `{ns}graph/provenance`; retired terms are migrated as a file opens
  ([File formats and vocabulary](https://app.linked.archi/la-gram/docs/reference/file-formats/)).

While the app runs, the browser's console has it, for looking around:
`window.__LA_GRAM_APP__`, `__LA_GRAM_UI__`, `__LA_GRAM_COLLAB__` and `__LA_GRAM_MODULES__`.

## Where to start

1. `npm ci`, then `npm run dev`, and open http://localhost:8080/ ([Building](#building)).
2. Read `src/index.ts`, then `createApp` in `src/app.ts`: the whole start-up, in order.
3. Pick the layer of your change from the table above; each folder's main file opens with a comment that
   says what it does and why.
4. Before a pull request: `npm run typecheck && npm test`, and `npm run test:browser:parts` after a change to
   the canvas or the panels ([Testing](#testing-and-benchmarks)).

## Building

The TypeScript source builds the web app, the desktop app (Electron), the la-gram-git command line, the room
server, the room client and the embedded preview and editor. MkDocs builds the documentation site
([Writing the documentation](#writing-the-documentation)). Every command runs from the checkout's top folder.

```sh
npm ci                 # the dependencies, from package-lock.json
npm run build:web      # the web app, into dist/web/
npm run dev            # a development build, served on http://localhost:8080
```

`npm ci` takes seconds with npm's cache filled: *added 422 packages*. Electron's own binary (a 125 MB
download for macOS on Apple silicon) is not part of it: Electron 44 downloads it the first time it runs,
once, saying *Downloading Electron binary...*.

### Requirements

| Tool | Needed for | Version |
|---|---|---|
| Node.js and npm | everything | **22 or later** (`engines` in `package.json`); la-gram-git, once built, runs on 20 or later (its own `engines`) |
| Python 3 | `npm run serve` and `npm run dev`, which serve with `python3 -m http.server`; and the documentation | any Python 3 to serve; **3.11 or later** for the documentation |
| Google Chrome | `npm run test:browser`, `npm run bench`, `npm run icons`, `npm run docs:screenshots` | the system's, or `LA_GRAM_CHROME` ([Testing](#chrome)) |
| Docker | the two container images only | any |

Node 22 and npm are not all you need to run la-gram locally: `npm run dev` stops without Python 3.

```console
$ node --version
v25.2.1
$ python3 --version
Python 3.14.0
```

### npm scripts

#### `npm run build`

All six webpack targets, in production mode: the web app, the desktop app's three parts, la-gram-git and
the room server.

```console
$ npm run build
…
  web (webpack 5.105.4) compiled with 2 warnings in 38460 ms
  electron-main (webpack 5.105.4) compiled successfully in 22746 ms
  electron-preload (webpack 5.105.4) compiled successfully in 21303 ms
  electron-renderer (webpack 5.105.4) compiled with 2 warnings in 42252 ms
  la-gram-git (webpack 5.105.4) compiled successfully in 31065 ms
  rooms-server (webpack 5.105.4) compiled successfully in 21277 ms
```

The two warnings are webpack's size hints, against its 244 KiB recommendation: one names the assets
over it, among them the WebAssembly (4.12 MiB), the main bundle (3.44 MiB) and ArchiMate 3.2's relationship
shapes (1.24 MiB); the other the entry point (3.44 MiB). Expected, and harmless.

#### `npm run build:canvas`

Builds the read-only `@linked.archi/la-gram-canvas` package into `dist/canvas/`, with la-gram's version: webpack
writes `package.json`'s into the manifest, which `packages/la-gram-canvas/` leaves without one. Use the host
application's existing kernel store and palette to draw a saved diagram. Pass the host's asset resolver when bundled assets
are served under a custom base. The browser host can style the SVG through the component's `canvas` part.

```sh
npm run build:canvas
npm pack ./dist/canvas --pack-destination dist
```

Import `renderDiagramPreview` in the consuming app's browser build and call it with a connected host element
and the model options. The package resolves `@linked.archi/kernel` and `n3` through the consumer. A host
installs it from npm, where each la-gram release stages it with la-gram's version
([The packages on npm](RELEASING.md#the-packages-on-npm)), together with the kernel version it names as its peer.

```ts
renderDiagramPreview(container, {
  store,
  modelIri,
  viewIri,
  palette,
  label: diagramLabel,
  language: 'en',
  resolveAsset: path => new URL(`assets/${path}`, assetBase).href,
  overlays: [boardIri],
});
```

The preview draws the diagram alone unless `overlays` names the model's overlays whose annotations and highlights
go over it, by IRI; the kernel's `overlaysOf(store)` lists a model's.

`renderDiagramPreview` draws at once, so the drawing lacks what the page has not loaded yet: icons are not filled in,
and pictures inside boxes are missing. Line ends always have la-gram's built-in shapes instead of the published ones. A
host that writes the drawing out, or shows it once and does not draw it again, uses `renderCompleteDiagramPreview`
with the same arguments:

```ts
const svg = await renderCompleteDiagramPreview(container, options);
```

It returns the drawing once all of these have been loaded. The preview is empty until then. What cannot be loaded, or
takes longer than 10 seconds, is as `renderDiagramPreview` draws it.

#### `npm run build:session`

Builds the `@linked.archi/la-gram-session` package into `dist/session/`, with la-gram's version, as
`build:canvas` does. Each la-gram release stages it on npm with that version
([The packages on npm](RELEASING.md#the-packages-on-npm)).

```sh
npm run build:session
npm pack ./dist/session --pack-destination dist
```

Serve the package's `site/` directory on the host's origin. The TypeScript exports describe the messages.
The host transfers a message port with the opening snapshot, selected view and pinned metamodel documents.
It can then collect the edited RDF and apply it to its own draft. The editor uses the normal editing tools
and session history, including File's TriG download for recovering staged work.

#### `npm run build:web`

The web app alone, in production mode, into `dist/web/` ([web output](#the-web-app)). This is what the
release deploys.

```console
$ npm run build:web
…
  web (webpack 5.105.4) compiled with 2 warnings in 10431 ms
$ ls dist/web
3af2f08a210aab7ebadd.wasm
599.56d894bd.js
…
assets
bundle.84052483.js
bundle.84052483.js.LICENSE.txt
bundle.84052483.js.map
diagram-js.css
docs
favicon.ico
favicon.svg
git.29feaea7.js
git.29feaea7.js.map
index.html
```

#### `npm run build:cli`

la-gram-git, into `packages/la-gram-git/` ([la-gram-git output](#la-gram-git)). Then run it from
there:

```console
$ npm run build:cli
…
  la-gram-git (webpack 5.105.4) compiled successfully in 3224 ms
$ node packages/la-gram-git/dist/la-gram-git.js --version
0.1.0
```

#### `npm run build:rooms-server`

The room server, into `packages/rooms-server/` ([the room server's output](#the-room-server)). Then run it from
there:

```console
$ npm run build:rooms-server
…
  rooms-server (webpack 5.105.4) compiled successfully in 2122 ms
$ node packages/rooms-server/dist/rooms-server.js --version
0.1.0
```

The server has a version of its own, in `packages/rooms-server/package.json`, and is released on a tag of its own
([The room server](RELEASING.md#the-room-server)).

To work with a server while you develop, `npm run collab` starts it from the source, without a build
([Collaboration server](HOSTING.md#run-it)).

#### `npm run build:rooms-client`

Builds the `@linked.archi/rooms-client` package into `dist/rooms-client/`
([the room client's output](#the-room-client)), with la-gram's version, as `build:canvas` does. Another program joins a
room with it, and the package's [README](packages/rooms-client/README.md) says how. Each la-gram release stages it on
npm with that version ([The packages on npm](RELEASING.md#the-packages-on-npm)).

```console
$ npm run build:rooms-client
…
The room client is in dist/rooms-client.
$ npm pack ./dist/rooms-client --pack-destination dist
…
linked.archi-rooms-client-0.7.0-alpha.tgz
```

The TypeScript compiler makes the modules, not webpack, because the program that uses the client bundles them itself,
and because the compiler makes the types too. What the package offers is what `src/rooms/client/index.ts` exports. A new
name there is a promise to other programs, so give it a doc comment, and add it to the README.

#### `npm run build:electron`

The desktop app's main process, preload and renderer, into `dist/electron/`. `npm run electron` runs the
result; `npm run package` builds it first.

```console
$ npm run build:electron
…
  electron-main (webpack 5.105.4) compiled successfully in 7643 ms
  electron-preload (webpack 5.105.4) compiled successfully in 6864 ms
  electron-renderer (webpack 5.105.4) compiled with 2 warnings in 14219 ms
```

#### `npm run build:dev`

All targets in development mode ([mode](#--mode)): unminified, with inline source maps. Name one target
after `--`:

```console
$ npm run build:dev -- --config-name web
> webpack --mode development --config-name web
  web (webpack 5.105.4) compiled successfully in 3857 ms
```

A development build of `dist/web` is not one to deploy. Rebuild with `npm run build:web` before
`npm run test:browser` or `npm run docs:screenshots`.

#### `npm run serve`

Serves `dist/web/` on port **8080** with `python3 -m http.server 8080 --directory dist/web`, which
**needs Python 3**. It builds nothing: build first. It serves the documentation too, at `/docs/`, once
`npm run docs:build` has run. Python's server sends `.wasm` as `application/wasm` and `.ttl` as
`text/turtle`.

When port 8080 is taken, run the same server on another:

```console
$ python3 -m http.server 41238 --directory dist/web
$ curl -s -o /dev/null -w '%{http_code} %{content_type}\n' http://127.0.0.1:41238/docs/
200 text/html
$ curl -s -o /dev/null -w '%{http_code} %{content_type}\n' http://127.0.0.1:41238/3af2f08a210aab7ebadd.wasm
200 application/wasm
```

#### `npm run dev`

A development build of the web app, then `npm run serve`: http://localhost:8080. `npm start` does
exactly the same. Rebuild by running it again; there is no watch mode. Both need Python 3 for the
serving half. In `package.json`:

```text
"start": "npm run build:dev -- --config-name web && npm run serve",
"dev": "npm run build:dev -- --config-name web && npm run serve",
```

With port 8080 taken, run the two halves, [`build:dev`](#npm-run-builddev) and the server on another
port, [as above](#npm-run-serve).

Open http://localhost:8080/?model=docs/examples/shop.ttl for the example model, after
`npm run docs:build`.

#### `npm run electron`

Runs the desktop app from `dist/electron/main.cjs`, unpackaged, after `npm run build:electron`. On macOS
its Dock icon is la-gram's.

```console
$ npm run build:electron && npm run electron
…
> electron dist/electron/main.cjs
```

In a terminal of VS Code, see [ELECTRON_RUN_AS_NODE](#electron_run_as_node).

#### `npm run package`

`npm run build:electron`, then `scripts/package-electron.mjs`: the desktop app, ready to run, in
`dist/packages/la-gram-<platform>-<arch>/`.

| Option | Values | Default |
|---|---|---|
| `--platform` | `darwin`, `win32`, `linux` | **this machine's** |
| `--arch` | `x64`, `arm64` | **this machine's** |

What the packager is told, every time:

| Setting | Value |
|---|---|
| contents | `package.json` and `dist/electron/`, without `.map` files, in an `asar` archive; no sources, tests or `node_modules` |
| app name and version | `la-gram`, the version in `package.json` |
| Electron | the version installed in `node_modules` |
| icon | `src/icons/app-icon.icns` (macOS), `.ico` (Windows); the window's icon on Linux |
| macOS bundle id and category | `archi.linked.la-gram`, `public.app-category.developer-tools` |
| Windows metadata | company *Linked.Archi*, product *la-gram*, description *la-gram — Semantic Modeller for Enterprise and IT Architecture* |
| signing | none: the macOS app keeps Electron's ad-hoc signature; the release re-signs it ad hoc ([Releasing](RELEASING.md#desktop-apps)) |

The Electron runtime for the target comes from the cache `npm ci` filled, or is downloaded once. Another
platform's app is built the same way, off that platform.

```console
$ npm run package
…
Packaged: dist/packages/la-gram-darwin-arm64
$ /usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' dist/packages/la-gram-darwin-arm64/la-gram.app/Contents/Info.plist
archi.linked.la-gram
```

The target named after `--`, here this machine's own, spelled out; `--platform win32 --arch x64` builds
the Windows app the same way:

```console
$ npm run package -- --platform darwin --arch arm64
…
Packaged: dist/packages/la-gram-darwin-arm64
```

### Build switches

#### `LA_GRAM_GIT`

`LA_GRAM_GIT=off` leaves Git storage out of the build: the module is not in the bundle, its chunk
(`git.<hash>.js`) is not written, and nothing in the app offers it. **Any other value, or none, keeps
it.** It applies to every target that bundles the app: web, desktop renderer and la-gram-git.

```console
$ LA_GRAM_GIT=off npm run build:web
…
$ ls dist/web | grep '^git\.' || echo "no git.* chunk"
no git.* chunk
$ npm run build:web
$ ls dist/web | grep '^git\.'
git.29feaea7.js
git.29feaea7.js.map
```

To turn Git storage off without rebuilding, use the deployment's `modules.git`
([configuration](https://app.linked.archi/la-gram/docs/reference/configuration/#modules)).

#### `LA_GRAM_CONFIG`

`LA_GRAM_CONFIG=<file>` copies that JSON file into the build as `la-gram.config.json`, beside
`index.html`, in the web build and in the desktop renderer, and so into `npm run package`'s app. The
file is copied as it is; the app checks it when it starts
([Deployment configuration file](https://app.linked.archi/la-gram/docs/reference/configuration/)). Without it, the build has no
configuration file.

```console
$ LA_GRAM_CONFIG=deploy/acme.json npm run build:web
…
$ ls dist/web | grep config
la-gram.config.json
```

The run above used a scratch file with a Git host list and a default folder; `cmp` found the copy
identical.

#### `__LA_GRAM_ASSETS_VERSION__`

A digest of every file under `node_modules/@linked.archi/kernel/assets/` (names and contents), 12 hex digits, made at build time. la-gram
adds it to every bundled asset's address as `?v=`, so that a browser never draws a cached icon or
metamodel after the bundle changed, and keeps them while it did not. *About la-gram* shows it as
*Bundled metamodels snapshot …*, and *Copy version info* includes it.

```text
/assets/archimate4/icons/business-actor.svg?v=e4882df07d49
```

#### `__LA_GRAM_BUILD__`

la-gram's version, from `package.json`, and the main components it is built with, each with the version
and licence its own package states, for *About la-gram*'s *Built with*. The desktop build adds Electron.
`channel` is empty, except in the alpha, which is built with `LA_GRAM_CHANNEL=alpha`. From this build:

```text
{version:"0.7.0-alpha",channel:"",components:[{name:"diagram-js",version:"14.11.3",license:"MIT"},{name:"oxigraph",version:"0.5.13",license:"MIT OR Apache-2.0"},{name:"n3",version:"2.13.12",license:"MIT"},{name:"rdf-validate-shacl",version:"0.5.10",license:"MIT"},{name:"lit",version:"3.3.2",license:"BSD-3-Clause"},{name:"dockview",version:"8.11.1",license:"MIT"},{name:"@codemirror/view",version:"6.39.17",license:"MIT"},{name:"cytoscape",version:"3.34.3",license:"MIT"},{name:"d3-force",version:"3.0.1",license:"ISC"},{name:"yjs",version:"13.6.33",license:"MIT"},{name:"@hocuspocus/provider",version:"4.11.0",license:"MIT"}]}
```

#### `--mode`

webpack's mode, which every script sets:

| Value | Source maps | Used by |
|---|---|---|
| `production` | separate `.map` files, shipped beside the bundles | `build`, `build:web`, `build:cli`, `build:rooms-server`, `build:electron`, the release |
| `development` | inline (`eval-source-map`), faster to build | `build:dev`, `dev`, `start` |

The difference shows in `dist/web`: the production build has a `.map` beside each bundle, the
development build none.

```console
$ npm run build:web && ls dist/web | grep -c '\.map$'
…
5
$ npm run build:dev -- --config-name web && ls dist/web | grep -c '\.map$'
…
0
```

#### `--config-name`

Which of the six targets to build; name several by repeating it. Without it, all six.

| Name | Entry | Output |
|---|---|---|
| `web` | `src/index.ts` | `dist/web/` |
| `electron-main` | `src/electron-main.ts` | `dist/electron/main.cjs`, `app-icon.png` |
| `electron-preload` | `src/electron-preload.ts` | `dist/electron/preload.cjs` |
| `electron-renderer` | `src/index.ts` | `dist/electron/renderer/` |
| `la-gram-git` | `src/cli/bin.ts` | `packages/la-gram-git/dist/la-gram-git.js` |
| `rooms-server` | `src/rooms/server/bin.ts` | `packages/rooms-server/dist/rooms-server.js` |

```sh
npx webpack --mode production --config-name electron-main --config-name electron-preload
```

### Outputs

#### The web app

`dist/web/`, which is cleaned on each build **except its `docs/` folder**, where `npm run docs:build`
writes the documentation:

| File | Is |
|---|---|
| `index.html` | the page: `src/index.html` with the tag that loads the app's script, which `scripts/app-page.mjs` adds |
| `bundle.<8 hex>.js` and chunks `<name>.<8 hex>.js` | the app, named by content; `git.<8 hex>.js` is Git storage |
| `<hex>.wasm` | Oxigraph, the RDF store |
| `*.map` | source maps, shipped |
| `assets/` | the bundled metamodels ([below](#bundled-assets)) |
| `diagram-js.css`, `favicon.svg`, `favicon.ico` | the canvas's stylesheet and the icons |
| `la-gram.config.json` | only with `LA_GRAM_CONFIG` |
| `docs/` | the documentation, kept across builds |

The documentation built first survives a later app build:

```console
$ npm run docs:build && npm run build:web && test -f dist/web/docs/index.html && echo kept
…
kept
```

#### Bundled assets

The installed kernel’s `assets/` is copied into the web build, the desktop renderer and la-gram-git as it is, with the same
layout as meta.linked.archi's published tree, files starting with `.` left out. It is what la-gram uses
offline and first ([`assets`](https://app.linked.archi/la-gram/docs/reference/url-parameters/#assets)), and what
[Bundled metamodels and icons](#bundled-metamodels-and-icons) describes how to update through a new kernel package.
The room server gets the Turtle files only, without the icons, because it draws nothing.

Every build replaces the generated asset copy. In the packages of la-gram-git and of the room server,
`assets/` is beside `dist/`, so the build cleans that generated folder explicitly before copying; a semantic
file removed from the source snapshot must also disappear from the package.

```console
$ ls dist/web/assets
archimate3	catalog.ttl
archimate4	core
basic		core-vis
```

#### la-gram-git

`packages/la-gram-git/dist/la-gram-git.js`, an ES module for Node 20 or later, unminified, with its
dependencies left as imports for npm to install. The build also copies `assets/`, `ci/` and `LICENSE`
beside it, since la-gram-git reads the bundled metamodels and the CI templates from there. All of it is
git-ignored; `npm pack` packs it ([Container image](#building-it)).

```console
$ ls packages/la-gram-git
Dockerfile	dist
LICENSE		docs
README.md	package.json
assets		smoke
ci
```

#### The room server

`packages/rooms-server/dist/rooms-server.js`, an ES module for Node 22 or later, unminified, with its
dependencies left as imports for npm to install. The build also copies `assets/`, `LICENSE` and `NOTICE` beside it.
From `assets/` the server takes the prefixes with which it writes a room's model. All of it is git-ignored;
`npm pack` packs it ([Container image](#the-room-servers-container-image)).

```console
$ ls packages/rooms-server
Dockerfile	README.md	package.json
LICENSE		assets
NOTICE		dist
```

#### The room client

`dist/rooms-client/`, cleaned on each build: the modules of `src/rooms/client/` and `src/rooms/protocol.ts` as ES
modules, each with its types in a `.d.ts` file. Beside them are the manifest with la-gram's version, the README, the
licence and the notice. The kernel, `n3` and Yjs stay imports. They are the package's peers, which npm installs with it
in a program that does not have them.

```console
$ ls dist/rooms-client dist/rooms-client/client
dist/rooms-client:
LICENSE		README.md	package.json	protocol.js
NOTICE		client		protocol.d.ts

dist/rooms-client/client:
collisions.d.ts		index.js		room-connection.d.ts
collisions.js		rdf-yjs-binding.d.ts	room-connection.js
index.d.ts		rdf-yjs-binding.js
```

### Environment for Electron

#### `ELECTRON_SKIP_BINARY_DOWNLOAD`

`ELECTRON_SKIP_BINARY_DOWNLOAD=1` told older Electron packages to skip downloading their binary at
`npm ci`. la-gram's CI sets it for every job, since no job runs Electron, and `npm run package`
downloads each target's Electron itself. **With Electron 44 it changes nothing**: Electron no longer
downloads at install, but the first time it runs (`npm run electron`, the browser suite's Electron
test), and `node node_modules/electron/install.js` fetches it on purpose. Both installs below gave the
same 422 packages and no Electron binary until it was first asked for:

```console
$ ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci
…
added 422 packages, and audited 423 packages in 2s
$ npm ci
…
added 422 packages, and audited 423 packages in 2s
$ node -e "console.log(require('electron'))"
Downloading Electron binary...
…/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron
```

The two installs ran in scratch copies of `package.json` and `package-lock.json`, not in the checkout.

#### `ELECTRON_RUN_AS_NODE`

**Must be unset.** Set, Electron starts as plain Node, and the desktop app fails at once. VS Code sets
it in its terminals: run the app with it unset there.

```console
$ ELECTRON_RUN_AS_NODE=1 npm run electron
…
TypeError: Cannot read properties of undefined (reading 'registerSchemesAsPrivileged')
…
$ env -u ELECTRON_RUN_AS_NODE npm run electron
> electron dist/electron/main.cjs
```

## Testing and benchmarks

| Command | Runs | In CI |
|---|---|---|
| [`npm run typecheck`](#npm-run-typecheck) | the TypeScript compiler, with no output | yes |
| [`npm test`](#npm-test) | the unit and integration tests, in Vitest with jsdom | yes, without the benchmarks |
| [`npm run test:browser`](#npm-run-testbrowser) | the browser suite, in Chrome against `dist/web`, and the desktop app's | the tests of rooms only |
| [`npm run test:browser:parts`](#npm-run-testbrowserparts) | the same suite in parts, several at the same time: the way to run all of it | no |
| [`node scripts/check-rooms-packages.mjs`](#the-rooms-packages) | the packages of the room server and the room client, packed, installed in empty projects and used; or the server's image | yes, both |
| [`npm run bench`](#npm-run-bench) | the benchmark, in Chrome | no |

Before a pull request, run what CI runs:

```sh
npm run typecheck && npx vitest run --exclude '**/{*-bench,bench-*}.test.ts'
```

and, after a change to rooms, the tests of rooms as CI's `rooms` job runs them, and the check of the
[rooms packages](#the-rooms-packages):

```sh
npm run build:web && npm run test:browser -- tests/browser/rooms.spec.ts
npm run build:rooms-server && npm run build:rooms-client && node scripts/check-rooms-packages.mjs
```

### `npm run typecheck`

`tsc --noEmit`: the whole project type-checked, its tests included, nothing written. It prints nothing when
all is well, and the errors with their files and lines when not. Vitest runs the tests without checking their
types, so a wrong type in a unit test shows only here and in your editor. The builds read
`tsconfig.build.json`, which is `tsconfig.json` without the unit tests.

```console
$ npm run typecheck

> la-gram@0.1.0 typecheck
> tsc --noEmit

```

### `npm test`

Vitest, once: every `src/**/*.test.ts` (property tests included), in jsdom with the shims in
`tests/setup/jsdom-shims.ts`. It needs no build and no browser. Name test files after `--` to run only
those. Two variants:

| Script | Runs |
|---|---|
| `npm test` | Vitest once (`vitest --run`) |
| `npm run test:watch` | Vitest in watch mode: again on every change, until Q |
| `npm run test:coverage` | Vitest once, with V8 coverage of `src/**/*.ts`: a table in the terminal and an HTML report in `coverage/` |

The kernel’s own tests run in the kernel repository; the 14 app-dependent integrations stay in
`src/__tests__/kernel/`. `kernel-package.test.ts` checks runtime dependency identity and build asset sources.

An exported ArchiMate exchange file is checked against the format's published schemas — [the 3.1
ones](https://www.opengroup.org/xsd/archimate/3.1/), with the [`xml.xsd`](https://www.w3.org/2001/xml.xsd) they
import — copied unchanged into `src/__tests__/fixtures/xsd/`, with `xmllint-wasm`, libxml2 compiled to
WebAssembly: no network and no `xmllint` installed. `exchange-schema.test.ts` pins the schemas' digests, and lists
what an export holds that they do not declare.

An ArchiMate 4 model is exported in the draft ArchiMate 4 exchange format, whose schemas change with the draft and
are not in the repository. `exchange-draft-schema.test.ts` checks an export against them where a folder that holds
them is named to it, and is skipped everywhere else, CI included:

```sh
LA_GRAM_DRAFT_SCHEMAS=<the folder of the draft's schemas> \
LA_GRAM_DRAFT_SCHEMAS_INCREMENTAL=<the folder of its incremental set> \
npx vitest run src/__tests__/exchange-draft-schema.test.ts
```

Either variable alone runs its part. The schemas are read where they are: do not copy them into the repository.

Undo and redo are also tested with random histories (`src/ui/canvas/__tests__/undo-histories.property.test.ts`).
In a history, two tabs over one model make edits, and undo and redo their own steps, in any order. After every
action the model has to be one that la-gram could have written: `undo-history-harness.ts`, beside the test, lists
what that means. `npm test` runs the same 200 histories every time, so a failure is a failure of the change under
test. Two variables search further:

| Variable | Sets | Default |
|---|---|---|
| `UNDO_HISTORIES` | the number of histories | **200** |
| `UNDO_SEED` | the seed that the histories are made from | **160** |

```console
$ UNDO_HISTORIES=2000 UNDO_SEED=7 npx vitest run src/ui/canvas/__tests__/undo-histories.property.test.ts
…
 Test Files  1 passed (1)
      Tests  1 passed (1)
   Duration  34.31s
```

A history that fails is printed in its shortest form, with the seed and the path that run it again.

The suite includes benchmark tests (`*-bench.test.ts`, `bench-*.test.ts`), which time the machine they
run on. `npm test` runs them last and on their own — Vitest's *timing* project, after the *unit* project's
files, which run side by side — so they time the code and not the other tests; CI leaves them out with
`--exclude`. `npm test -- --project unit` runs the rest alone, `npm test -- --project timing` only the
benchmarks.

A test has 20 s, and so has a hook (`beforeAll`, `beforeEach`): the mounted app loads whole metamodels in
2–3 s. With `CI` set, as on GitHub's runners, they have 60 s: a runner is four to six times slower than a
developer's machine, and slower still for a test that makes much garbage on Node 22, the version CI tests on.
A heavier test names its own limit — one that switches presentation many times has 60 s, 180 s on CI, since
each switch generates the palette again over a copy of the metamodels. A test or a hook that hangs still fails.

```console
$ npm test -- src/__tests__/config.test.ts

> la-gram@0.1.0 test
> vitest --run src/__tests__/config.test.ts

 RUN  v1.6.1 …

 ✓ src/__tests__/config.test.ts  (19 tests) 5ms

 Test Files  1 passed (1)
      Tests  19 passed (19)
```

```console
$ npm run test:watch -- src/__tests__/config.test.ts
…
 ✓ src/__tests__/config.test.ts  (19 tests) 5ms
…
 PASS  Waiting for file changes...
       press h to show help, press q to quit
```

```console
$ npm run test:coverage -- src/__tests__/config.test.ts --coverage.include=src/config.ts
…
 % Coverage report from v8
-----------|---------|----------|---------|---------|---------------------------
File       | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s
-----------|---------|----------|---------|---------|---------------------------
All files  |   94.66 |    86.11 |      90 |   94.66 |
 config.ts |   94.66 |    86.11 |      90 |   94.66 | ...26-228,236-238,276-277
-----------|---------|----------|---------|---------|---------------------------
```

### `npm run test:browser`

The browser suite: Vitest drives Chrome with Playwright against the built web app, `dist/web`, served by
the suite's own static server, and `tests/browser/electron.spec.ts` starts the desktop app from
`dist/electron`. It covers what jsdom cannot: the canvas, the WebAssembly store, the worker, the panels,
Git merges in the page, and the desktop app's isolation.

- **Build first:** `npm run build:web`, and `npm run build:electron` for the Electron tests, which are
  skipped without `dist/electron` or Electron's binary. `npm run test:browser:build` builds the web app
  and runs the suite in one go.
- **Chrome:** the system's, or `LA_GRAM_CHROME` ([below](#chrome)).
- **The panels:** what a test does to the panels round the views goes through `tests/browser/shell.mjs`:
  open a tab, fold it, maximize it, dock it elsewhere or float it, lay a panel over the workspace, read a
  panel's box, resize a panel, narrow the window. The documentation's screenshots, the video and the benchmark use it too. Where the panels are,
  and the handles they are dragged by, are the shell's own, so a change to them is made there once.
- **Known faults of rooms:** a test of a fault that rooms still have is written as the behaviour that a
  repair must give and marked `it.fails`. Vitest counts such a test as `expected fail` while the fault
  is there. Once the fault is gone, the test fails with `Expect test to fail`: remove `.fails` in the
  change that repairs the fault. No such test is left. The tests in `tests/browser/rooms.spec.ts` are of
  faults that are repaired, and keep them repaired.
- **Screenshots** go to `test-results/browser/`, git-ignored.
- **CI runs the tests of rooms only.** The workflow's `rooms` job builds the web app and runs
  `tests/browser/rooms.spec.ts` in the runner's Google Chrome, as
  `npm run test:browser -- tests/browser/rooms.spec.ts` runs it here. The rest of the browser suite and the
  Electron test run only where you run them. Run the whole suite before a release, and after any change to
  the canvas, the panels or the desktop app, [in parts](#npm-run-testbrowserparts).

With `dist/web` and `dist/electron` built:

```console
$ npm run test:browser
…
 ✓ tests/browser/git-merge.spec.ts  (4 tests) 6578ms
 ✓ tests/browser/electron.spec.ts  (2 tests) 2638ms

 Test Files  4 passed (4)
      Tests  76 passed (76)
   Duration  105.43s
```

### `npm run test:browser:parts`

The whole browser suite, in parts that run at the same time. `npm run test:browser` is for one file or one test. As one
process, the whole suite takes longer and needs much more memory, because `tests/browser/workbench.spec.ts` opens more
than 80 browsers and closes them only at its end. Here each part is a process of its own with about 20 tests.

Build first, as for `npm run test:browser`:

```console
$ npm run build:web && npm run build:electron && npm run test:browser:parts
…
329 tests in 19 parts, 3 at a time. Their output goes to test-results/browser-parts/.
workbench-2: 19 passed, 26 s
…
rooms-7: 17 passed, 37 s

329 of 329 tests passed, 260 s
```

| After `--` | Sets | Default |
|---|---|---|
| `--at-once <number>` | how many parts run at the same time | one for every four cores of the processor, and at most **3** |
| `<file>` … | the files whose tests run, such as `tests/browser/rooms.spec.ts` | all of them |

- **The result:** the tests that failed are listed at the end, each with its part and its error. The whole output of a
  part is in `test-results/browser-parts/`, git-ignored, for example in `workbench-2.log`. The exit status is 1 if a
  test failed, and also if a test of the suite did not run.
- **On a busy computer**, let fewer parts run: `npm run test:browser:parts -- --at-once 1`. A test waits for a limited
  time, so it can fail when other programs need the processor or the memory.
- **What is a part:** `workbench.spec.ts` and `rooms.spec.ts` are divided by their top-level `describe` groups. So a
  group in these two files opens its own pages and does not need another group. Any other file is one part, because its
  groups may share a page.

### Chrome

The browser suite, the benchmark, `npm run icons` and `npm run docs:screenshots` drive Google Chrome
through Playwright: the system's Chrome by default (Playwright's `chrome` channel). `LA_GRAM_CHROME`
names another Chrome or Chromium executable instead, for a machine without Chrome or with it elsewhere.

```console
$ LA_GRAM_CHROME=/tmp/la-gram-docs-nowhere/chrome npm run docs:screenshots
…
Chrome did not start (LA_GRAM_CHROME=/tmp/la-gram-docs-nowhere/chrome): browserType.launch: Failed to launch chromium because executable doesn't exist at /tmp/la-gram-docs-nowhere/chrome
Install Google Chrome, or set LA_GRAM_CHROME to the path of a Chrome or Chromium executable.
```

On macOS, the system's Chrome is
`LA_GRAM_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"`.

### The rooms packages

`scripts/check-rooms-packages.mjs` checks the packages of the room server and the room client as npm gives them to
others. It packs both, installs each packed file in an empty project, and lets two people work in a room on the
installed server with the installed client. Ana creates the room with the component Billing, and Ben joins it. Then the
script stops the server, Ben makes the component Ledger, and once the server runs again, Ana has Ledger too. The
packages that the two depend on come from the npm registry.

The script also checks the types of the TypeScript examples in the client's
[README](packages/rooms-client/README.md), each as a module of the project that the client is installed in. So write
each example there with its imports.

Build the packages first:

```console
$ npm run build:rooms-server && npm run build:rooms-client && node scripts/check-rooms-packages.mjs
…
   0.4 s  linked.archi-rooms-client-0.7.0-alpha.tgz: 14 files, 54 kB, unpacked 191 kB
   4.6 s  the client is installed in an empty project
   5.9 s  the 6 examples in the client's README have the right types
   6.2 s  linked.archi-rooms-server-0.1.0.tgz: 53 files, 678 kB, unpacked 6150 kB
   7.6 s  the server is installed in an empty project
   8.2 s  [rooms-server] 0.1.0, protocol 2: ws://localhost:60609, rooms in …/server/data/rooms
   8.3 s  Ana is in a new room
…
  11.0 s  Ana has the Ledger that Ben made meanwhile
…
  12.9 s  The packages are as they should be.
```

An option names another server to check. The client is always the one that the script packs.

| Option | The server that is checked |
|---|---|
| none | the one that the script packs, from `packages/rooms-server/` |
| `--packed-server <file>` | a file that `npm pack` has made before |
| `--image <image>` | a container of this image ([The room server's container image](#the-room-servers-container-image)) |

CI's job `rooms-packages` packs the server, checks the packed file with `--packed-server`, builds the image from it, and
checks the image with `--image`. A release of the server publishes this file on npm, and images that are built from it
([The room server](RELEASING.md#the-room-server)).

### `npm run bench`

What a modeller waits for on a large model: the built web app opens each model in Chrome, then its
largest view, renames an element in it, and opens the model again over itself, and the memory it holds
is measured; then the Graph tab, round the model's most connected element, at each depth from 1 to 5.
Then comes the Graph tab's sweep, on a graph model made for it ([below](#the-graph-tab)), *Arrange view*
on three diagrams made for it ([below](#arrange-view)), and last ten tabs on the largest of them
([below](#tabs)). Build first with `npm run build:web`. Each model gets a browser of its own, and tables
are printed.

| Option | Values | Default |
|---|---|---|
| `--sizes <n,n…>` | the sizes of generated models, in triples | **10 000, 50 000, 100 000, 250 000, 500 000**, when no model file is given |
| `--view-size <n>` | the nodes of each generated model's largest view | **40** |
| `--nesting <share>` | the share of each generated view's nodes drawn inside a container node ([`npm run bench:model`](#npm-run-benchmodel)) | **0**: none |
| `--graph` | the Graph tab's sweep alone, without the other models | **off**: the sweep follows the models |
| `--layout` | *Arrange view* alone, without the other models; with `--graph`, the two without the models | **off**: it follows the Graph tab's sweep |
| `--tabs` | the tabs pass alone, without the other models; with `--graph` or `--layout`, those passes without the models | **off**: it follows *Arrange view* |
| `--out <file>` | where the results go, as JSON | **`test-results/bench/results-<date and time>.json`** |
| model files | your own models, instead of generated ones: `npm run bench -- path/to/model.ttl …`; an ArchiMate exchange file (`.xml`) is imported with *File › Import ArchiMate exchange…* into the app opened empty | — |

Generated models are kept in `test-results/bench/`, as `model-<n>.ttl` (with `-view<m>` for another view size and
`-nest<share>` for nesting: `model-300000-nest0.5.ttl`), `graph.ttl` and `layout-<n>.ttl`, and reused when they are
there. A model file of your own is read where it is,
never copied. `--out` names a file, not a folder. All of `test-results/` is git-ignored.

The models' table gives, for each model:

- **Open**: until opening was done — for an exchange file, the import, from the file chosen — with the longest
  task and the longest the UI thread was held, the gap between two ticks of a 50 ms timer, tasks run back to back
  included;
- **Findings**: how many, and when they came;
- **Validated in the worker**: the whole validation and its SPARQL-based rules, from the console note
  la-gram writes for a validation of more than a second, whose slowest rules are listed under the table;
- **Renderer at its peak**: the resident memory of the page's process, its workers included, until the findings came
  and over the whole run, sampled every 200 ms with `ps` (Linux and macOS; *–* elsewhere);
- the largest view, a rename, opening again over itself, the Graph tab at depth 5, and the heap after a collection.

A small generated model, its largest view ten nodes, the results to a scratch file:

```console
$ npm run bench -- --sizes 1000 --view-size 10 --out /tmp/la-gram-docs-bench/sizes.json
…
model-1000-view10.ttl … opened in 1.99 s
graph.ttl, the Graph tab's sweep …
…
| Model | Triples | Open (s) | Longest task (s) | UI held at most (s) | Findings (after opening, s) | Validated in the worker: all, SPARQL-based rules (s) | Renderer at its peak: opening, in all (MiB) | Largest view: nodes, open (s) | Rename: UI blocked (ms) | Findings after rename (s) | Open again, over it (s) | Graph, depth 5: elements, laid out, at rest (s), p95 frame (ms) | Heap: UI + worker (MB) |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| model-1000-view10.ttl | 984 | 1.99 | 0.75 | 0.78 | 10 (2.07) | – | 824, 824 | 11, 0.04 | 0 | 0.31 | 0.09 | 30, animated, 1.38, 17 | 27 + 26 |
…
```

*Validated in the worker* is *–* here: la-gram notes only a validation of more than a second.

A model file of your own:

```console
$ npm run bench -- /tmp/la-gram-docs-bench/model.ttl --out /tmp/la-gram-docs-bench/results.json
…
model.ttl … opened in 4.18 s
…
| model.ttl | 958 | 4.18 | 0.98 | 1.22 | 11 (4.18) | – | 1350, 1353 | 11, 0.06 | 0 | 0.32 | 0.12 | 30, unchanged, 0.00, 17 | 36 + 26 |
…
```

An exchange file is imported rather than opened, and its row says so. The slowest rules of each validation the
console noted follow the table. A model of 365 126 triples, for example:

```console
$ npm run bench -- path/to/large-model.xml
…
large-model.xml … imported in 6.13 s
…
| large-model.xml (imported) | 365,126 | 6.13 | 3.10 | 4.63 | 3013 (23.4) | 15.0, 5.93 | 3005, 3170 | 293, 0.18 | 60 | 0.66 | 3.67 | 2396, rings, 0.61, 817 | 266 + 208 |

The slowest SPARQL-based rules of each whole validation:

- large-model.xml: CapabilityWithoutBehaviorRealizationShape 2500 ms, BusinessProcessOwnershipShape 1386 ms, SingleBusinessObjectOwnerShape 583 ms, SingleDataWriterShape 583 ms
…
```

Times depend on the machine: compare runs made on the same one.

#### The Graph tab

Each Graph measurement makes the call a user's click makes — selecting an element, or a depth — and
waits for the graph at rest, sampling the animation frames meanwhile. It is made in four **passes**:
*animated*, and under *reduced motion*, each at the processor's own speed and slowed four times
(*4× CPU*: Chrome's CPU throttling, through its DevTools protocol), which stands for a typical laptop.

- **The depth walk**, on every model: round the element with the most relationships, depth 1 to 5. The
  models' table has the column *Graph, depth 5: elements, laid out, at rest (s), p95 frame (ms)*, from
  the animated pass: how many elements, how Force laid them out — *animated*, *at once*, *rings*, or
  *unchanged* when the depth reached nothing more — when it came to rest, and the 95th percentile of
  the frame intervals.
- **The sweep**, on `test-results/bench/graph.ttl`: a tree of each size from 100 to 3 000 elements (12 300
  Application Components and 17 207 Flow relationships, made by `generateGraphModel` in
  `scripts/bench-model.mjs`), each drawn whole at depth 5 from its root, smallest first; in an animated
  pass, its last element is dragged 200 px after. The sweep's table gives, for each size and pass: how it
  was laid out, the time to rest from the call, the call's own time, the median and the 95th-percentile
  frame interval, the longest task (and the longest after the call), the layout's steps, its mean step,
  the alpha it reached, and the p95 frame while the element was dragged (*not measured* where the drag
  was not live). An animated pass stops at the first size whose median frame passes 100 ms; the sizes
  after it are *not measured*.

**The limits.** The sweep measures the force layout's three limits, `animateMaxNodes`,
`liveDragMaxNodes` and `forceMaxNodes` in `src/ui/panels/graph-force.ts`, and checks them. la-gram's are
**100**, **100** and **800** ([Relationship graph › Layout](https://app.linked.archi/la-gram/docs/guide/graph/#layout)). To measure them
again:

1. Set the three to 5 000, then `npm run build:web` and `npm run bench -- --graph`.
2. Read the *4× CPU* rows. Each limit is the largest size at and below which every size passes:
   `forceMaxNodes`, the reduced-motion mean step at most 16 ms; `animateMaxNodes`, at most that, the
   animated median frame at most 20 ms, its p95 at most two 60 Hz frames (33 ms), and the graph at rest
   within 3 s of the call's return (*At rest* less *The call*); `liveDragMaxNodes`, between the two, the
   drag's p95 at most 50 ms.
3. Set the values, build again, and run `npm run bench -- --graph` again.

Every run ends by checking each row of the sweep against the limits it ran with: animated up to
`animateMaxNodes` in an animated pass, laid out at once otherwise, in rings above `forceMaxNodes`; and
that none of the three is above 3 000, the sweep's largest size. When one does not hold, the run fails
with exit code 1, after writing its results, as a measuring run with limits of 5 000 does.

The sweep alone, with la-gram's limits:

```console
$ npm run bench -- --graph --out test-results/bench/graph-regression.json
…
graph.ttl, the Graph tab's sweep …
  100 elements, animated: animated, at rest in 2.50 s, p95 frame 17 ms
  200 elements, animated: at once, at rest in 1.00 s, p95 frame 817 ms
…
Graph sweep, graph.ttl (limits: animateMaxNodes 100, liveDragMaxNodes 100, forceMaxNodes 800)

| Elements | Pass | Laid out | At rest (s) | The call (s) | Median frame (ms) | p95 frame (ms) | Longest task (ms) | after the call (ms) | Steps | Mean step (ms) | Alpha | Drag p95 (ms) |
|--:|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| 100 | animated | animated | 2.50 | 0.61 | 17 | 17 | 615 | 194 | 300 | 0.3 | 0.001 | 17 |
| 200 | animated | at once | 1.00 | 0.67 | 17 | 817 | 667 | 177 | 200 | 0.5 | 0.001 | not measured (not live) |
…
| 1000 | animated | rings | 0.78 | 0.78 | 933 | 933 | 174 | 174 | – | – | – | not measured (animation past 100 ms a frame) |
| 1200 | animated | not measured | | | | | | | | | | |
…
| 800 | reduced motion, 4× CPU | at once | 5.42 | 2.27 | 17 | 17 | 2275 | 765 | 129 | 11.6 | 0.012 |  |
| 1000 | reduced motion, 4× CPU | rings | 2.79 | 2.79 | 3300 | 3300 | 560 | 560 | – | – | – |  |
…
test-results/bench/graph-regression.json
```

The end of a measuring run, the three limits at 5 000:

```console
$ npm run bench -- --graph --out test-results/bench/graph-measuring-2.json
…
test-results/bench/graph-measuring-2.json

The Graph tab's limits do not hold:
- animateMaxNodes is 5000: above 3000, the sweep's largest size
- liveDragMaxNodes is 5000: above 3000, the sweep's largest size
- forceMaxNodes is 5000: above 3000, the sweep's largest size
```

#### Arrange view

Three generated models, `test-results/bench/layout-100.ttl`, `layout-500.ttl` and `layout-2000.ttl`, each
one diagram of that many elements with every relationship between them drawn — two from each element, to
elements of the types ArchiMate 4.0 permits, so twice as many relationships, between every band. Each is
opened, validation is let finish, and *Arrange view…* is run from the canvas toolbar with the dialog's
defaults, at the processor's own speed and at *4× CPU*. The table gives, for each: whether ELK laid it out
or the grid, the time from *Arrange* to la-gram's message, the UI blocked in that time (the long tasks
summed), the longest task, and how many pairs of elements are over one another.

The run fails with exit code 1, after writing its results, when a diagram at the processor's own speed was
placed in the grid, was not arranged, or has an element over another. ELK's effort by the diagram's size
(Req 21.13) was set from these runs.

```console
$ npm run bench -- --layout
…
layout-100.ttl, Arrange view …
  100 elements, CPU 1×: elk, 0.43 s, longest task 101 ms
  100 elements, CPU 4×: elk, 0.82 s, longest task 594 ms
layout-500.ttl, Arrange view …
  500 elements, CPU 1×: elk, 1.92 s, longest task 525 ms
…
Arrange view

| Elements | Relationships | Pass | Laid out by | Arranged in (s) | UI blocked (ms) | Longest task (ms) | Overlapping pairs |
|--:|--:|---|---|--:|--:|--:|--:|
| 100 | 200 | CPU 1× | ELK | 0.43 | 101 | 101 | 0 |
| 100 | 200 | CPU 4× | ELK | 0.82 | 594 | 594 | 0 |
| 500 | 1000 | CPU 1× | ELK | 1.92 | 525 | 525 | 0 |
| 500 | 1000 | CPU 4× | ELK | 4.24 | 2929 | 2929 | 0 |
| 2000 | 4000 | CPU 1× | ELK | 6.62 | 2141 | 2078 | 0 |
| 2000 | 4000 | CPU 4× | ELK | 16.0 | 11540 | 11301 | 0 |

test-results/bench/results-2026-11-15T11-15-07-873Z.json
```

The layout itself runs in a worker; the long tasks are writing its result and drawing the diagram again.

#### Tabs

On the largest of those diagrams, `layout-2000.ttl` (2 000 elements, 4 000 relationships), opened and
validated: one tab, then five and ten, each tab more opened on the same view with *Open in a new tab*,
drawn. For each number the table gives the memory after a collection — the JS heap, the DOM's nodes and
listeners, the renderer's resident memory (`ps`, as above) — and the time of one edit, an element renamed
as the Properties tab renames it: in the page, until what it set off in its task is done, then the UI
blocked until the findings came and it settled. Then a selection's time, the median of five, with *Sync
selection* on and off. The lines under the table: with ten tabs, opening the first, its view changed since
it was last open; the model opened again over another, with one tab and then with its ten kept, until
they are back, and the memory then; and opening one of those ten not opened since.

```console
$ npm run bench -- --tabs
layout-2000.ttl, tabs …
  opened again with one tab in 1.35 s
  1 tabs: 97 MB heap, edit 236 ms in the page
  5 tabs: 143 MB heap, edit 211 ms in the page
  10 tabs: 202 MB heap, edit 206 ms in the page
  ten tabs kept, opened again in 1.89 s
Tabs on the bench view (2,000 elements, 4,000 relationships)

| Tabs | Heap (MB) | DOM nodes | Listeners | Renderer (MiB) | Edit: in the page (ms) | Edit: UI blocked, findings included (ms) | Selection, Sync selection on (ms) | Selection, off (ms) |
|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| 1 | 97 | 136,043 | 17,986 | 1462 | 236 | 199 | 59 | 45.5 |
| 5 | 143 | 327,045 | 26,256 | 1961 | 211 | 179 | 63.4 | 52.2 |
| 10 | 202 | 565,535 | 36,591 | 2328 | 206 | 176 | 93.7 | 66.1 |

- A tab opened, its view changed while it was not open (10 tabs): 471 ms
- The model opened again, one tab: 1.35 s (UI blocked 1302 ms)
- The model opened again, its 10 tabs kept: 1.89 s (UI blocked 1846 ms); then 97 MB heap, 136,848 DOM nodes, 18,393 listeners, renderer 1679 MiB
- A tab of those opened, not opened since: 744 ms
```

A tab not open keeps its drawing, so the memory grows with the tabs; it is brought up to date only as it
opens, so an edit costs what it costs with one tab, and opening it costs a switch of tabs and one sync of its
diagram. Of a model's tabs put back, only those open in their places are drawn: the others cost nothing until
first opened, when they are drawn.

### `npm run bench:model`

Writes a generated benchmark model, to open by hand or to give to `npm run bench`. The same options give
the same model: the elements of 30 types, two permitted relationships each, laid-out views, and a few
planted faults (an unnamed element in every 997, an impermissible relationship in every 503), so
validation always finds the same. It prints what it wrote, as JSON.

| Option | Values | Default |
|---|---|---|
| `--triples <n>` | about how many triples | **10000** |
| `--view-size <n>` | the nodes in the largest view | **40** |
| `--seed <n>` | the generator's seed | **1** |
| `--language <v>` | the ArchiMate version: `4.0` or `3.2` | **`4.0`** |
| `--nesting <share>` | the share of each view's other nodes drawn inside a container node of the view (`arch-vis:inNode`), from 0 to 1: the view's first Location, or its first node when it shows none | **0**: none |
| `--out <file>` | the file to write | **`model-<n>[-view<m>][-am3][-nest<share>].ttl`**, in the checkout's top folder |

`--view-size`, `--seed`, `--language` and `--nesting` are not in the README; they are in the script. The
kernel keeps the same script. Its timing test of the bundled SPARQL-based rules nests half of each view's
nodes.

```console
$ npm run bench:model -- --triples 1000 --view-size 10 --seed 2 --language 3.2 --out /tmp/la-gram-docs-bench/model.ttl
…
{"out":"/tmp/la-gram-docs-bench/model.ttl","triples":842,"elements":30,"relationships":60,"views":3,"nodes":32,"nested":0,"links":28,"unnamed":0,"notPermitted":0}
$ npm run bench:model -- --triples 1000 --out /tmp/la-gram-docs-bench/model-am4.ttl
…
{"out":"/tmp/la-gram-docs-bench/model-am4.ttl","triples":1010,"elements":30,"relationships":60,"views":1,"nodes":30,"nested":0,"links":60,"unnamed":0,"notPermitted":0}
$ npm run bench:model -- --triples 300000 --nesting 0.5 --out /tmp/la-gram-docs-bench/model-nested.ttl
…
{"out":"/tmp/la-gram-docs-bench/model-nested.ttl","triples":305307,"elements":8824,"relationships":17648,"views":221,"nodes":9704,"nested":4631,"links":17418,"unnamed":8,"notPermitted":35}
```

### The merge benchmark

In the **linked-archi-kernel checkout**, two tests time and test the shared three-way merge, the one *Save to Git* and `la-gram-git merge` use, and
take their size from the environment:

| Variable | Test | Default |
|---|---|---|
| `MERGE_BENCH_TRIPLES` | `src/model-manager/__tests__/model-merge-bench.test.ts`: reads and merges a generated model of this many triples within a time limit | **100 000** (the limit: 1 s, more in proportion above 116 667 triples) |
| `MERGE_RUNS` | `src/model-manager/__tests__/model-merge.property.test.ts`: the number of random cases per property | **60** |

```console
$ MERGE_BENCH_TRIPLES=10000 npx vitest run src/model-manager/__tests__/model-merge-bench.test.ts
…
merge bench: 9980 lines; reading one version 23 ms; merging 20 ms; 1 conflicts; diff by element 6 ms, 6 concepts
 ✓ src/model-manager/__tests__/model-merge-bench.test.ts  (1 test) 67ms
$ MERGE_RUNS=5 npx vitest run src/model-manager/__tests__/model-merge.property.test.ts
…
 ✓ src/model-manager/__tests__/model-merge.property.test.ts  (4 tests) 130ms
```

`MERGE_BENCH_TRIPLES=350000` measures the large case the test was written for; `MERGE_RUNS=1000`
searches longer.

## Bundled metamodels and icons

The installed `@linked.archi/kernel` package owns the bundled semantic assets: ArchiMate 4.0 and 3.2,
Basic, the core vocabularies, icons, markers and the catalogue. They are in
`node_modules/@linked.archi/kernel/assets/`. The web app uses this snapshot first; the desktop app and
la-gram-git use it alone ([asset modes](https://app.linked.archi/la-gram/docs/reference/url-parameters/#assets)). Every build copies the
installed snapshot into its output `assets/` directory. la-gram supplies the build's asset digest to the
kernel's asset source and bundled image URLs for cache versioning.

A catalogue entry does not mean the language is bundled offline. Other languages, including LeanIX,
load by IRI when selected. Uploaded documents and the chosen asset mode work through the same kernel
loader. Reopen the application to refresh documents already held in a session.

### Updating the snapshot

Refresh and qualify assets in the **linked-archi-kernel repository**, following its development guide.
Its asset synchronizer is the only implementation. la-gram takes an updated kernel package; it does
not maintain or edit a second source snapshot.

la-gram installs the kernel from the public npm registry,
[`@linked.archi/kernel`](https://www.npmjs.com/package/@linked.archi/kernel), pinned to one exact version. To
take a new release, `0.1.6` say:

```sh
npm install --save-exact @linked.archi/kernel@0.1.6
npm run typecheck
npm test
npm run build
npm run test:browser:parts
```

Give `packages/la-gram-canvas`, `packages/la-gram-session` and `packages/rooms-client` that version as their peer
dependency, and commit the manifests and the lockfile together. A host takes the packages from la-gram's next
release, with that kernel version; the workspace pins the same kernel, for the two-tool gate.
`kernel-package.test.ts` checks the pin — an exact version, resolved from `registry.npmjs.org`, the packages'
peers the same — dependency identity and asset ownership.

#### Trying a change before it is published

A change to meta's assets or to the kernel is tried in la-gram before either is published. It uses the checkouts
side by side (here `meta/`, which holds `meta-index` and the module repositories its `module-layout.json` names,
then `tools/platform/kernel/` and `tools/modeller/la-gram/`), and nothing is committed in la-gram:

1. **meta.** Make the change in the module repository that holds the file. meta-index assembles the modules into
   one tree, with every file at its published path, and its checks run there; they need Java 25. From
   `meta/meta-index`, with its `.venv` set up as its README says (`prepare` takes a folder that does not exist
   yet):

   ```sh
   .venv/bin/python build.py lock build/try.lock.json
   .venv/bin/python build.py prepare build/try.lock.json build/try
   (cd build/try/tree && bash .scripts/validate.sh --ci)
   ```

2. **The kernel** takes that tree into `assets/`. Run `--check` first: only the files changed in meta should
   differ. Skip the two `sync-assets` lines for a kernel change without assets.

   ```sh
   npm run sync-assets -- --meta ../../../meta/meta-index/build/try/tree --check
   npm run sync-assets -- --meta ../../../meta/meta-index/build/try/tree
   npm run typecheck && npm test
   npm pack --ignore-scripts --pack-destination dist/npm
   ```

3. **la-gram** installs that archive without saving it, and builds on it. `package.json` and the lockfile keep
   the registry's version, so `kernel-package.test.ts` still passes and nothing is left to commit. Use an
   archive, not a link to the checkout, which can resolve a second instance of n3 or Oxigraph.

   ```sh
   npm install --no-save ../../platform/kernel/dist/npm/linked.archi-kernel-<version>.tgz
   npm run typecheck && npm test
   npm run build
   npm run test:browser:parts
   npm run serve        # or npm run electron
   ```

4. **Back** to the registry's kernel: `npm ci`. The kernel's `assets/` keep meta's working copy until meta
   publishes. `npm run sync-assets -- --check` then shows whether the site serves the same bytes.

#### Building the snapshot

Builds copy the installed package's assets without fetching updates. Their `?v=` digest is computed
from that same package's file names and contents ([Building](#__la_gram_assets_version__)). Changing
the package's assets changes the digest. Each output replaces its generated asset copy, removing
files the new package no longer contains.

### `npm run icons`

Renders la-gram's own icons from their SVGs, with Chrome (the system's, or `LA_GRAM_CHROME`), after
`src/icons/favicon.svg` or `src/icons/app-icon.svg` changed. Every file it writes is kept in the
repository, beside its SVG:

| File | From | For |
|---|---|---|
| `favicon.ico` | the mark, at 16, 32 and 48 px | browsers that take no SVG favicon, and whatever asks for `/favicon.ico` |
| `app-icon.icns` | the mark on a tile; the bare mark at 32 px and less | the macOS app, in `npm run package` |
| `app-icon.ico` | the same | the Windows app |
| `app-icon.png` | the tile, 512 px | the window's icon on Windows and Linux, and the Dock's while the app runs unpackaged on macOS |

It overwrites those four files: review the change with `git diff --stat src/icons` before committing.

```sh
npm run icons
git diff --stat src/icons
```

The documentation's logo, `docs-site/assets/images/la-gram.svg`, is a copy of `src/icons/favicon.svg`;
copy it again when the mark changes ([Writing the documentation](#the-logo)).

## Writing the documentation

The documentation site is Markdown in `docs-site/`, built by [MkDocs](https://www.mkdocs.org/) with
[Material for MkDocs](https://squidfunk.github.io/mkdocs-material/) into `dist/web/docs/`, inside the web
app's folder. The release puts the two in place together, so https://app.linked.archi/la-gram/docs/
always describes the app deployed beside it ([Releasing](RELEASING.md#installed-by-the-server)).

| Path | Holds |
|---|---|
| `mkdocs.yml` | the site's configuration and its navigation |
| `docs-site/` | the pages, by section: `getting-started/`, `guide/`, `reference/`, and `index.md` and `troubleshooting.md`. What is for whoever builds, releases or hosts la-gram is not there: it is in the repository's `DEVELOPING.md`, `RELEASING.md` and `HOSTING.md` |
| `docs-site/assets/` | the logo, `images/la-gram.svg`, and the screenshots, `screenshots/<section>/<page>/` |
| `docs-site/examples/shop.ttl` | the example model the pages open in la-gram |
| `docs-site/stylesheets/extra.css` | Linked.Archi's colours |
| `scripts/docs/` | the build's hooks, the runner of the `docs:*` commands, the environment check and the screenshot script |
| `requirements-docs.txt` | every Python package of the toolchain, at an exact version |

### Commands

| Command | Does |
|---|---|
| `npm run docs:setup` | makes `.venv-docs/`, the documentation's own Python environment, and installs `requirements-docs.txt` into it, exactly: `pip install --no-deps`, then `pip check` |
| `npm run docs:build` | `mkdocs build --strict`, into `dist/web/docs/`: any warning fails it |
| `npm run docs:serve` | `mkdocs serve`: the site at http://127.0.0.1:8000/la-gram/docs/, rebuilt on every save |
| `npm run docs:screenshots` | the User guide's screenshots, from the built app ([below](#screenshots)) |

Arguments after `--` go to `pip install` (setup) or to MkDocs: `npm run docs:serve -- --dev-addr
127.0.0.1:8001` when port 8000 is taken.

- **`.venv-docs` is always the interpreter**: `.venv-docs/bin/python`, or `.venv-docs\Scripts\python.exe`
  on Windows. **`VIRTUAL_ENV` is ignored**, so another project's active environment, with its own MkDocs
  or Material, never builds the site.
- **`PYTHON`** names the Python that `docs:setup` makes the environment from: 3.11 or later, `python3` by
  default (`python` on Windows). It is read by `setup` only. An existing `.venv-docs` is reused; one made
  from a Python older than 3.11 must be removed first, and setup says so.
- **Before `build` and `serve`**, `scripts/docs/check_env.py` confirms that `.venv-docs` has exactly the
  versions `requirements-docs.txt` pins. If it has not, or there is no `.venv-docs`, the command stops
  with exit code 2: *No Python environment for the documentation, or not the one requirements-docs.txt
  pins: run npm run docs:setup (Python 3.11 or later).*
- **`NO_MKDOCS_2_WARNING=true`** is set for every command the runner starts, and in CI's `docs` job.
  Material for MkDocs otherwise prints, on every build, its team's warning that MkDocs 2.0 will not run
  it. That is about a future MkDocs the site does not use: the toolchain is pinned to MkDocs 1.6
  ([Material's maintenance mode](#materials-maintenance-mode-and-zensical)).

```console
$ npm run docs:setup
…
No broken requirements found.
$ npm run docs:build
INFO    -  Cleaning site directory
INFO    -  Building documentation to directory: …/dist/web/docs
INFO    -  moved 184 inline scripts into 7 files
INFO    -  Documentation built in 0.48 seconds
$ npm run docs:serve -- --dev-addr 127.0.0.1:41240
…
INFO    -  [22:18:38] Watching paths for changes: 'docs-site', 'mkdocs.yml', 'ci', 'packages/la-gram-git/docs'
INFO    -  [22:18:38] Serving on http://127.0.0.1:41240/la-gram/docs/
```

Another environment active, and a Python too old or missing (exit codes 0, 2 and 2):

```console
$ VIRTUAL_ENV=/tmp/la-gram-docs-other-venv npm run docs:build
…
INFO    -  Documentation built in 0.48 seconds
$ PYTHON=/usr/bin/python3 npm run docs:setup
…
/usr/bin/python3 is Python 3.9; the documentation needs 3.11 or later: name one with PYTHON=<path>.
$ PYTHON=/tmp/la-gram-docs-nowhere/python npm run docs:setup
…
No Python at /tmp/la-gram-docs-nowhere/python: install Python 3.11 or later, or name one with PYTHON=<path>.
```

What `check_env.py` says of an environment that does not match a pin (here a scratch list pinning
Material 9.7.6):

```console
$ .venv-docs/bin/python scripts/docs/check_env.py /tmp/la-gram-docs-lock.txt
mkdocs-material: 9.7.7 installed, 9.7.6 required
```

The warning `NO_MKDOCS_2_WARNING` keeps out, as Material prints it without the variable:

```text
 │  ⚠  Warning from the Material for MkDocs team
 │
 │  MkDocs 2.0, the underlying framework of Material for MkDocs,
 │  will introduce backward-incompatible changes, including:
 …
```

**The docs and the app, locally.** `npm run build:web` keeps `dist/web/docs/` (webpack's clean step
leaves that folder alone), so the order of the two builds does not matter. `npm run dev` or
`npm run serve` then serve the documentation at http://localhost:8080/docs/ beside the app. Links from
the documentation to the app are absolute, `https://app.linked.archi/la-gram/…`, so a local preview opens
production for them. So are the app's links to its documentation: *la-gram documentation* in la-gram's
menu opens https://app.linked.archi/la-gram/docs/, so open the local copy by its address.

### Writing rules

- **Front matter:** every page starts with a `title` and a one-sentence `description`, one line of at most
  200 characters. A page without one fails the strict build. Other fields, such as `date` or `tags`, are
  accepted and not used ([below](#what-the-site-leaves-out)).

    ```yaml
    ---
    title: Git storage
    description: Open, pull and save models with GitHub or GitLab, check for remote changes regularly, preserve local edits and resolve conflicts in la-gram.
    ---
    ```

- **Language:** British English with the Oxford `-ize` (*realize*, *organization*), plain and precise.
  Do not count the languages or frameworks la-gram offers: the catalogue grows.
- **UI labels** in *italics*, exactly as the app shows them, menus joined with › (*File › Settings…*).
- **Keys** with `++ctrl+z++`, which the site shows as a key, Ctrl+Z; where Windows and macOS differ, linked tabs,
  `=== "Windows and Linux"` and `=== "macOS"`, as on [Keyboard and mouse](https://app.linked.archi/la-gram/docs/reference/keyboard/).
- **Options:** each setting, key, flag or parameter under its own heading, or as a row of a table under
  one, with what it does, its values, its default in **bold**, and an example: a code block, numbered
  steps or a `!!! example`.
- **Caveats** as admonitions; `!!! warning` for security.
- **Examples are real:** run every command shown, and quote its output, shortened with `…`. Use Acme and
  `example.org`, `git.example.com` and the like, and placeholders for anything of a real installation:
  `<deploy-host>`, `<web-root>`. No server's own configuration, paths, user names or certificates.
- **Links:** to other pages, relative `.md` links; to the app, `https://app.linked.archi/la-gram/…`; to
  semantic assets, their full `https://meta.linked.archi/…` IRIs; to a repository file, its GitHub
  `blob/main/…` address. A relative link out of `docs-site/` fails the strict build.
- **Unimplemented features** appear only in [Not yet in la-gram](https://app.linked.archi/la-gram/docs/troubleshooting/#not-yet-in-la-gram).
- **Embedding a repository file**: a line `--8<-- "ci/github/la-gram-git.yml"` inside a fenced block is
  replaced by that file. To show the line itself, as here, write it with a `;` in front:
  `;--8<-- "…"` shows as the line without the `;`. An unescaped one is expanded without a word.

    ```text
    ;--8<-- "ci/github/la-gram-git.yml"
    ```

**Snippet limits.** An embedded file is read from the checkout's top folder, must exist (a missing one
fails the build), may not lead out of it, and may not be a URL. `docs:serve` reloads on changes to
`docs-site/`, `mkdocs.yml`, and the two folders embedded today: `ci/` and `packages/la-gram-git/docs/`.

### Screenshots

`npm run docs:screenshots` makes the User guide's screenshots, from the production web build in Chrome,
with the example model open: `/la-gram/?model=docs/examples/shop.ttl&assets=offline`, at 1600 × 1000 and a
scale of 2, each in a fresh browser context, every wait for a state. It writes
`docs-site/assets/screenshots/guide/<page>/*.png`, and only once all of them succeeded, so a failed run
leaves the committed ones as they were. The PNGs are committed, because CI does not make them.

One of them, `models-and-views/definitions.png`, opens the example with definitions of its own added: four
profiles, six property definitions and a list of values, which the script keeps (`SHOP_DEFINITIONS`) and
serves beside the build. *Model settings* lists definitions only for a model that has some, and the example
has none; it stays as it is ([The example model](#the-example-model)).

- **Build first:** `npm run build:web` (and `npm run docs:build`, for the example model it serves).
- **Chrome:** the system's, or `LA_GRAM_CHROME=<path>` ([Testing](#chrome)).
- **Exit codes:** 0 when all are written; 1 when a shot fails (a wait timed out, the page threw), naming
  the shot and what it waited for; 2 when the build, the model or Chrome is missing.
- **Look at each one** before committing it, and write its alt text from what it shows. Each goes in a
  `<figure markdown="span">` with a `<figcaption>`.

```console
$ npm run build:web && npm run docs:screenshots
…
docs-site/assets/screenshots/guide/index/workbench.png  427 KiB
docs-site/assets/screenshots/guide/canvas/context-pad.png  12 KiB
docs-site/assets/screenshots/guide/canvas/connect-existing-or-new.png  92 KiB
docs-site/assets/screenshots/guide/appearance/appearance-tab.png  104 KiB
docs-site/assets/screenshots/guide/settings/styles-tab.png  173 KiB
docs-site/assets/screenshots/guide/validation/validation-tab.png  89 KiB
docs-site/assets/screenshots/guide/sparql/questions-menu.png  83 KiB
docs-site/assets/screenshots/guide/graph/graph-tab.png  112 KiB
docs-site/assets/screenshots/guide/rdf-panel/rdf-panel.png  388 KiB
docs-site/assets/screenshots/guide/metamodels/metamodels-menu.png  146 KiB
docs-site/assets/screenshots/guide/model-tree/filter-options.png  205 KiB
docs-site/assets/screenshots/guide/models-and-views/definitions.png  125 KiB
12 screenshots, 1.91 MiB, at 1600×1000 × 2
$ LA_GRAM_CHROME=/tmp/la-gram-docs-nowhere/chrome npm run docs:screenshots
…
Install Google Chrome, or set LA_GRAM_CHROME to the path of a Chrome or Chromium executable.
```

A run on another Chrome version can give PNGs that differ byte for byte while showing the same: read the
change with your eyes, not with `git diff --stat`.

### The example model

`docs-site/examples/shop.ttl` is Acme's online shop, a small ArchiMate 4.0 model, in the namespace
`https://example.org/acme/shop/`. The build publishes it as `docs/examples/shop.ttl`, so a page opens it
with https://app.linked.archi/la-gram/?model=docs/examples/shop.ttl, and the screenshots show it.

**Its one warning is on purpose.** Nothing realizes the service *Gift wrapping*, so the Validation tab
shows the `ServiceWithoutRealizationShape` warning, which `validation-tab.png` needs. The model says so
itself, in RDF:

```turtle
@prefix skos: <http://www.w3.org/2004/02/skos/core#>.
@prefix m: <https://example.org/acme/shop/>.
m:model skos:editorialNote "Gift wrapping is realized by nothing on purpose: the documentation's Validation screenshot shows the ServiceWithoutRealizationShape warning it raises. The Shop server, in no view, is the only host of both components and the only provider of Hosting, which gives the three informational findings beside it."@en.
```

Do not "fix" it. The screenshot script waits for that warning, and stops if it is gone.

**Its Info findings come from the Shop server.** A node in no view, it realizes both application
components and is the only provider of the *Hosting* service, so the Validation page has a finding of each
kind to show: the two components deployed on one node, and Hosting's single point of failure, which only
*Model* lists. The kernel's interoperability fixture is this file too (`shop-seed.ttl`, byte for byte), and
counts on those three findings: change them there and here together.

**Editing it:**

1. Keep it exactly as la-gram writes it. **No Turtle comments**: `la-gram-git fix` removes them, and
   `la-gram-git check` fails a file that has them. Anything the file should say goes into RDF, as the
   editorial note does. Write bounds as `"40"^^xsd:double`: a bare `40.0` is a decimal in Turtle, and
   fails the core-vis shapes.
2. Or edit it in la-gram, and save it over the file with *File › Save*.
3. Then `npm run build:cli`, `node packages/la-gram-git/dist/la-gram-git.js fix docs-site/examples` and
   `node packages/la-gram-git/dist/la-gram-git.js check docs-site/examples`. The check must pass, with the
   *Gift wrapping* warning as its one `warning:` line. Its names are readable ones written by hand, such
   as `m:card-payment`, not the IRI layout la-gram mints, so the *IRI layout* lines list them: advisory,
   never failed, and on purpose, as the pages quote those names.
4. Regenerate the screenshots, and read the pages that quote the model.

```console
$ node packages/la-gram-git/dist/la-gram-git.js check docs-site/examples
✓ docs-site/examples/shop.ttl
  · 4 from the shapes' SPARQL-based rules (advisory):
  ·   warning: Gift wrapping (Service) · Service Gift wrapping is not realized by anything. (https://meta.linked.archi/archimate4/principle-shapes#ServiceWithoutRealizationShape)
  ·   info: Payments (Application Component) · Application component Payments is deployed on only one node or device (Shop server). Consider multi-node deployment for resilience. (https://meta.linked.archi/archimate4/principle-shapes#CriticalNodeSingleDeploymentShape)
  ·   info: Web shop (Application Component) · Application component Web shop is deployed on only one node or device (Shop server). Consider multi-node deployment for resilience. (https://meta.linked.archi/archimate4/principle-shapes#CriticalNodeSingleDeploymentShape)
  ·   info: Hosting (Service) · Service Hosting is provided by only one technology element (Shop server). Consider redundancy for critical infrastructure services. (https://meta.linked.archi/archimate4/principle-shapes#SinglePointOfFailureShape)
  · IRI layout (DD-41), advisory:
  ·   the model does not state its namespace (vann:preferredNamespaceUri), read as https://example.org/acme/shop/
  ·   23 outside it, not model, graph/… or {kind}/{id}: card-payment, card-payment-serves-web-shop, customer, … and 20 more
  ·   18 named before it (legacy): link-card-payment-serves-web-shop, link-customer-assigned-to-place-order, link-gift-wrapping-serves-customer, … and 15 more

1 model file checked: all well.
```

**It is tied to la-gram-git's releases.** The pipeline's `package` job checks the example on merge
requests and on `la-gram-git-v*` tags too ([Releasing](RELEASING.md#jobs)). A la-gram-git change that
writes files differently, or finds more, fails there until the example is brought up to date: run
`la-gram-git fix docs-site/examples`, then `npm run docs:screenshots`, and commit both.

### The CSP hook

app.linked.archi's Content-Security-Policy runs no inline script (`script-src 'self'
'wasm-unsafe-eval'`), and the docs are served under it, on the app's own site
([Hosting the web app](HOSTING.md#content-security-policy)). Material writes small inline
scripts into every page, without which none of its JavaScript (search, navigation, the palette toggle,
tabs, copy buttons) would start. `scripts/docs/csp_hook.py`, a MkDocs hook, makes the site run under
the policy as it is:

- it moves each inline script into a file of the site, `assets/javascripts/inline.<16 hex>.js`, named by
  its content, and puts a `<script src>` where it was, so order and position are kept. The same script
  on many pages is one file. Data blocks, such as Material's `application/json` configuration, stay;
- after the build, it checks every page and stylesheet for anything the policy would block, or a request
  to another site: an inline script or handler, a `javascript:` link, a script, stylesheet, font or frame
  from elsewhere, a Mermaid diagram, an image without `alt`. Each is a warning, which fails
  `npm run docs:build` and CI.

`scripts/docs/front_matter_hook.py`, the other hook, warns of a page without a valid `description`.

```text
INFO    -  moved 184 inline scripts into 7 files
```

**After editing a hook, restart `npm run docs:serve`; `npm run docs:build` always uses the current
code.** MkDocs keeps a hook it has loaded for as long as it serves.

The policy is not loosened for the docs: `'unsafe-inline'` on the app's own site would let an injected
script read what the web app keeps there, such as a remembered Git token
([stored data](https://app.linked.archi/la-gram/docs/reference/stored-data/#git-tokens)).

### The logo

`docs-site/assets/images/la-gram.svg`, the site's logo and favicon, is a byte-for-byte copy of
`src/icons/favicon.svg`. When the mark changes, copy it again, and compare:

```console
$ cp src/icons/favicon.svg docs-site/assets/images/la-gram.svg
$ cmp docs-site/assets/images/la-gram.svg src/icons/favicon.svg && echo identical
identical
```

### What the site leaves out

Kept out on purpose, most because they would break the policy or have every reader's browser ask
another site for something:

| Left out | Because |
|---|---|
| instant navigation (`navigation.instant`) | each page loads as a page of its own, with the scripts the CSP hook moved out of it, rather than being swapped in by script |
| search sharing (`search.share`) | its link is a `javascript:` URL, which the policy blocks |
| edit and view links (`content.action.*`), `repo_url` | with `repo_url`, Material's script asks GitHub's API for the project's stars from every reader's browser; the footer links to GitHub instead |
| Mermaid | Material loads it from a CDN; diagrams are SVG files |
| analytics, cookie consent | nothing is measured |
| Google Fonts (`theme.font: false`) | the system's fonts; the policy takes fonts from the site only |

**Front matter.** The site asks for `title` and `description` only: no `date`, `date_modified`, `tags`,
JSON-LD or `og:image`, though the Linked.Archi workspace's documentation conventions name `date`,
`date_modified` and `tags` as portable expectations. Material without template overrides emits none of
them, so they would do nothing here. The front-matter hook accepts those fields without a warning, so
adopting them later only adds them to the pages.

### Upgrading the toolchain

`requirements-docs.txt` pins every package, the three the site uses (MkDocs 1.6, Material 9.7,
pymdown-extensions 12) and what they bring, so a build next month is this build. Upgrade on purpose:

1. **Look for newer patches** of the three: `pip index versions mkdocs`, `pip index versions
   mkdocs-material`, `pip index versions pymdown-extensions`. Bump a direct pin to a newer 1.6.x, 9.7.x or
   12.x.
2. **Freeze locally:** in a fresh environment, Python 3.11 or later, install the three direct pins *with*
   their dependencies, then `pip freeze`.
3. **Freeze in CI's image**, if Docker is at hand:
   `docker run --rm -v "$PWD":/w -w /w python:3.14.10-slim-trixie sh -c 'python -m venv /tmp/v && /tmp/v/bin/pip install --quiet mkdocs==… mkdocs-material==… pymdown-extensions==… && /tmp/v/bin/pip freeze'`.
4. **Reconcile:** if the two freezes differ, the CI image's wins, since it builds the published site. Keep
   every version at or above the security floors the file notes. Rewrite its "What they bring" block.
5. **Verify:** `npm run docs:setup` (`--no-deps`, then `pip check`), `npm run docs:build`, and
   `npm run docs:screenshots`; then look at the built site under the server's policy, served as
   [Hosting the web app](HOSTING.md#hosting-the-web-app) shows.

```console
$ .venv-docs/bin/pip index versions mkdocs-material
mkdocs-material (9.8.1)
Available versions: 9.8.1, 9.8.0, 9.7.7, 9.7.6, …
$ .venv-docs/bin/pip index versions mkdocs
mkdocs (1.6.1)
$ .venv-docs/bin/pip index versions pymdown-extensions
pymdown-extensions (13.0)
```

Today 9.7.7 and 1.6.1 are the newest of their series. Material 9.8.1 and pymdown-extensions 13.0 are
newer series, a choice of their own.

#### Material's maintenance mode and Zensical

Material for MkDocs is in maintenance mode, with critical fixes and security updates only. 9.7.7 fixed
a cross-site scripting flaw in search suggestions. 9.8.0 is a security release that raises the minimum
versions of Material's dependencies and needs Python 3.11 or later; the pins of `requirements-docs.txt`
already meet those minimums. Its notice gives Material's end of life as 5 May 2027, and points to
Zensical, from the same team. Since 9.7.5, Material requires MkDocs below 2.0; MkDocs 2.0, if it ships,
drops the plugin and theme systems Material builds on.

The site is kept easy to move:

- only Material's built-in features, its own search, and Python-Markdown and pymdown-extensions;
- no third-party plugins, no template overrides, no extra JavaScript;
- MkDocs-specific code only in the two hooks, whose work is done by functions over the HTML text.

The ways forward: Material 9.8.1, which needs Python 3.11 or later, as the site already does, and
where Material's fixes now land; or Zensical before Material's end of life. Zensical reads `mkdocs.yml`, but does
not run hooks yet: the hook's functions would run as a pass over the built site instead, and its link
validation and strictness are to be checked against MkDocs'. It has its own search, so `plugins:
[search]` is the setting to look at again.

## Documents in the repository

These documents are kept with the code and are not part of the documentation site. Where one of them and
the site disagree, the site follows the code. The *Status* column says how current each document is.

| Document | What it is | Status |
|---|---|---|
| [`README.md`](README.md) | the repository's front page: what la-gram is, where to try it and read about it, and how to start working on it | current, in brief; this file, `RELEASING.md` and `HOSTING.md` give the detail |
| [`packages/la-gram-git/README.md`](packages/la-gram-git/README.md) | la-gram-git's README, as npm shows it | current; [la-gram-git command line](https://app.linked.archi/la-gram/docs/reference/la-gram-git/) adds the environment variables and aliases it leaves out |
| [`packages/rooms-server/README.md`](packages/rooms-server/README.md) | the room server's README, as npm shows it | current; [HOSTING.md](HOSTING.md#collaboration-server) adds a room's files, the HTTP interface and what happens when a save fails |
| [`ci/README.md`](ci/README.md) | the CI templates' README | current; [la-gram-git in CI](https://app.linked.archi/la-gram/docs/reference/la-gram-git-ci/) covers it, with the templates embedded |

`AGENTS.md` and `CLAUDE.md`, at the repository's root, are what coding agents read first. `AGENTS.md`'s
*Finishing a change* lists what a change updates: tests, the README and the documentation site.

The Gitaly guide, [`packages/la-gram-git/docs/gitaly.md`](packages/la-gram-git/docs/gitaly.md), is la-gram-git's
own, beside its package.

### Reading them in order

1. Start with the [README](README.md)
   and the top of this file, for the shape of the code.
2. Read [`AGENTS.md`](AGENTS.md) for the principles and conventions, and for what finishing a change takes.
3. Check [Not yet in la-gram](https://app.linked.archi/la-gram/docs/troubleshooting/#not-yet-in-la-gram) for
   the known limitations.

## la-gram-git's container image

What the image holds, its tags and how to run it are for the people who use it, in the documentation site's
[Container image](https://app.linked.archi/la-gram/docs/reference/container-image/); how each release builds
and publishes it is in [RELEASING.md](RELEASING.md#container-image). To build it yourself:

### Building it

From a la-gram checkout, after `npm ci`: build the package, pack it, and build the image from the packed
file. `packages/la-gram-git/.dockerignore` leaves out everything but `linked.archi-la-gram-git-*.tgz`, so
the build context is the packed package alone, exactly what npm would install.

```console
$ npm run build:cli && (cd packages/la-gram-git && npm pack)
…
npm notice filename: linked.archi-la-gram-git-0.1.0.tgz
npm notice package size: 853.2 kB
npm notice unpacked size: 7.0 MB
npm notice total files: 273
linked.archi-la-gram-git-0.1.0.tgz
$ docker build --build-arg VERSION=0.1.0 -t la-gram-git:docs-example packages/la-gram-git
…
$ docker run --rm la-gram-git:docs-example la-gram-git --version
0.1.0
```

Remove what the build left behind with `docker image rm la-gram-git:docs-example` and
`rm packages/la-gram-git/linked.archi-la-gram-git-*.tgz`.

### Build arguments

| Argument | Values | Default |
|---|---|---|
| `NODE_IMAGE` | the base image: any Node.js 20 or later image based on Debian, as `apt-get` installs Git | **`node:22-bookworm-slim`** |
| `VERSION` | the version written into the image's `org.opencontainers.image.version` label; it changes nothing else | **`0.0.0`** |

The release pipeline passes `VERSION` from the release tag. Read the labels with `docker image inspect`:

```console
$ docker build --build-arg VERSION=0.1.0 -t la-gram-git:docs-example packages/la-gram-git
…
#11 naming to docker.io/library/la-gram-git:docs-example done
$ docker image inspect --format '{{json .Config.Labels}}' la-gram-git:docs-example
{"org.opencontainers.image.description":"la-gram's architecture models in Git: checked, rewritten as la-gram writes them, compared and merged by element","org.opencontainers.image.documentation":"https://github.com/linked-archi/la-gram/tree/main/packages/la-gram-git","org.opencontainers.image.licenses":"Apache-2.0","org.opencontainers.image.source":"https://github.com/linked-archi/la-gram","org.opencontainers.image.title":"la-gram-git","org.opencontainers.image.version":"0.1.0"}
```

Another base image, Node 20's:

```console
$ docker build --build-arg VERSION=0.1.0 --build-arg NODE_IMAGE=node:20-bookworm-slim -t la-gram-git:docs-node20 packages/la-gram-git
…
$ docker run --rm la-gram-git:docs-node20 sh -c 'node --version && la-gram-git --version'
v20.20.2
0.1.0
```

## The room server's container image

How to run the image is in the package's [README](packages/rooms-server/README.md#the-image). To build it
yourself, from a la-gram checkout, after `npm ci`: build the package, pack it, and build the image from the packed
file. `packages/rooms-server/.dockerignore` leaves out everything but `linked.archi-rooms-server-*.tgz`, so the image
holds exactly what npm would install. The last command checks the image: it does with a container what it does with
the installed server ([The rooms packages](#the-rooms-packages)), and starts the server again in a new container on
the same volume. Ana and Ben use the room client's package here too, so it is built first.

```console
$ npm run build:rooms-server && (cd packages/rooms-server && npm pack)
…
npm notice filename: linked.archi-rooms-server-0.1.0.tgz
npm notice package size: 676.7 kB
npm notice unpacked size: 6.1 MB
…
npm notice total files: 53
…
linked.archi-rooms-server-0.1.0.tgz
$ docker build --build-arg VERSION=0.1.0 -t rooms-server:docs-example packages/rooms-server
…
$ docker run --rm rooms-server:docs-example rooms-server --version
0.1.0
$ npm run build:rooms-client && node scripts/check-rooms-packages.mjs --image rooms-server:docs-example
…
   2.3 s  rooms-server:docs-example: a new volume for the rooms, mounted at /data
   3.0 s  [rooms-server] 0.1.0, protocol 2: ws://localhost:1234, rooms in /data/rooms
   8.0 s  the container is healthy
…
  13.0 s  The image is as it should be.
```

The build arguments are those of [la-gram-git's image](#build-arguments), but `NODE_IMAGE` has to be an image of
Node.js 22 or later.

Remove what the build left behind with `docker image rm rooms-server:docs-example` and
`rm packages/rooms-server/linked.archi-rooms-server-*.tgz`.
