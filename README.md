# la-gram

A semantic modeller for enterprise and IT architecture, built on [Linked.Archi](https://linked.archi) metamodels.

**[Open la-gram](https://app.linked.archi/la-gram/)** ·
[Example model](https://app.linked.archi/la-gram/?model=docs/examples/shop.ttl) ·
[Example in the alpha](https://app.linked.archi/la-gram-alpha/?model=docs/examples/shop.ttl) ·
[Documentation](https://app.linked.archi/la-gram/docs/) ·
[Desktop app](https://app.linked.archi/la-gram/docs/getting-started/desktop/#download) ·
[Releases](https://github.com/linked-archi/la-gram/releases) ·
[Issues](https://github.com/linked-archi/la-gram/issues)

The model is RDF: its diagrams, the model tree, its files and a collaboration room are views of one store.
And la-gram has no code for any one modelling language. The palette, the relationships it allows, the
notation, the viewpoints, validation and the model's questions all come from the metamodels it loads:
ArchiMate 4.0 and 3.2, Basic and the Architecture Decisions and Architecture Processes extensions are
bundled, every other language, framework and extension of the [Linked.Archi catalogue](https://meta.linked.archi/)
loads on demand, and your own loads by its address or from files.

## What it does

Each links to its page in the documentation.

- **One model, many views** — diagrams, catalogs and matrices of one model; an element is one resource
  wherever it is shown, and every IRI is in the model's own namespace.
  [Models and views](https://app.linked.archi/la-gram/docs/guide/models-and-views/)
- **Any Linked.Archi metamodel** — the bundled ones, the published catalogue, or your own, uploaded.
  [Metamodels](https://app.linked.archi/la-gram/docs/guide/metamodels/)
- **Drawing by the metamodel's rules** — only the relationships it permits, in its order of proposal;
  nesting, figures and notes, pictures dropped or pasted, view references, annotations and highlights drawn over a
  diagram, shown or hidden, layout with ELK, copy and paste, undo for everything.
  [Drawing on the canvas](https://app.linked.archi/la-gram/docs/guide/canvas/)
- **Validation as you edit** — the metamodels' SHACL shapes, relationship tables and SPARQL-based rules, in
  a background worker. [Validation](https://app.linked.archi/la-gram/docs/guide/validation/)
- **Model tree and folders** — by type or in the model's folders, filtered by name, type, property or
  finding. [Model tree and folders](https://app.linked.archi/la-gram/docs/guide/model-tree/)
- **Properties** — what a type's vocabularies and shapes declare, custom properties, values proposed from
  the model. [Properties](https://app.linked.archi/la-gram/docs/guide/properties/)
- **Appearance per placement and per audience** — colours, fonts, figures, labels and pictures; styles to
  share, an element's own look; names, pictures and looks for each presentation context. [Appearance, labels and pictures](https://app.linked.archi/la-gram/docs/guide/appearance/)
- **Queries and questions** — SPARQL with results drawn as a view, the metamodels' model questions, the
  relationship graph. [SPARQL and model questions](https://app.linked.archi/la-gram/docs/guide/sparql/),
  [Relationship graph](https://app.linked.archi/la-gram/docs/guide/graph/)
- **History** — checkpoints and Git commits, compared by element; the versions that changed one concept.
  [History and checkpoints](https://app.linked.archi/la-gram/docs/guide/history/)
- **Files** — TriG by default and five other RDF formats; the ArchiMate Model Exchange format, imported and
  exported; a view as SVG or PNG. [Files, import and export](https://app.linked.archi/la-gram/docs/guide/files/)
- **Git** — open, pull and save on GitHub and GitLab, with a three-way merge, conflicts to choose, merge
  requests and optional auto-commit. [Git storage](https://app.linked.archi/la-gram/docs/guide/git/)
- **Collaboration** — real-time rooms that share the model, on a server that you start with one command,
  [`@linked.archi/rooms-server`](packages/rooms-server/README.md). Other programs join the rooms with
  [`@linked.archi/rooms-client`](packages/rooms-client/README.md).
  [Collaboration](https://app.linked.archi/la-gram/docs/guide/collaboration/)
- **In the browser or on the desktop** — the same app for macOS, Windows and Linux, offline, with everything
  bundled. [Desktop app](https://app.linked.archi/la-gram/docs/getting-started/desktop/)

[Your first model](https://app.linked.archi/la-gram/docs/getting-started/first-model/) walks through it in a
few minutes.

## la-gram-git

The command line for model files in Git, built from la-gram's own engine, so it says of a model file what
la-gram would: `check` (in CI too), `fix`, `diff` by element, and a merge driver.

```sh
npx @linked.archi/la-gram-git check --base origin/main   # every model file sound, and no new violation
npx @linked.archi/la-gram-git diff origin/main --comment  # the change by element, on the pull or merge request
npx @linked.archi/la-gram-git init github                 # or gitlab: the CI template; or merge-driver
```

[la-gram-git command line](https://app.linked.archi/la-gram/docs/reference/la-gram-git/) ·
[la-gram-git in CI](https://app.linked.archi/la-gram/docs/reference/la-gram-git-ci/) ·
[its package](packages/la-gram-git/README.md)

## Linked.Archi

la-gram is part of [Linked.Archi](https://linked.archi), architecture models as linked data.

| | |
|---|---|
| [meta.linked.archi](https://meta.linked.archi/) | the published metamodels — languages, frameworks, extensions — and the core vocabularies they build on |
| [Linked.Archi documentation](https://meta.linked.archi/docs/) | the [quick start](https://meta.linked.archi/docs/guide/quick-start/), the [modelling guide](https://meta.linked.archi/docs/guide/processes/modeling-guide/) and the [ArchiMate 4.0 modelling guide](https://meta.linked.archi/docs/guide/archimate/archimate-4.0-modeling-guide/) |
| [linked-archi/kernel](https://github.com/linked-archi/kernel) | the model engine la-gram installs — model operations, validation, RDF files — with the bundled metamodels |
| [linked-archi/sample-models](https://github.com/linked-archi/sample-models) | example models to open in la-gram |
| [linked-archi/rdf2docs](https://github.com/linked-archi/rdf2docs) | documentation sites generated from a model |

## Developing

```bash
npm ci                          # Node.js 22 or later
npm run dev                     # build and serve on http://localhost:8080
npm run collab                  # optional: a collaboration server on ws://localhost:1234
npm run typecheck && npm test
```

For whoever changes, releases or hosts la-gram, kept with the code:

- [DEVELOPING.md](DEVELOPING.md) — the architecture, building, testing and benchmarks, the bundled
  metamodels, writing the documentation, the specifications;
- [RELEASING.md](RELEASING.md) — releasing la-gram, la-gram-git and the collaboration server, and how
  app.linked.archi installs la-gram;
- [HOSTING.md](HOSTING.md) — hosting the web app and running the collaboration server.

[AGENTS.md](AGENTS.md) gives coding agents, and anyone new, the conventions and what finishing a change takes.

| Path | Holds |
|---|---|
| `src/` | the app: `app.ts` puts it together, `ui/` the workbench, `git/` Git storage, `cli/` la-gram-git |
| `server/` | what starts the collaboration server from the source, for `npm run collab`; the server itself is in `src/rooms/server/` |
| `packages/` | `la-gram-git`, the collaboration server (`rooms-server`), and what other apps build on, on npm with each la-gram release, under its version: the embedded preview and editing session (`la-gram-canvas`, `la-gram-session`) and the client with which they join a room (`rooms-client`) |
| `ci/` | la-gram-git's CI templates for GitHub Actions and GitLab CI |
| `docs-site/` | the documentation site's source (MkDocs) |
| `tests/browser/` | the browser suite (Playwright) |
| `docs/` | the broader Linked.Archi tool specification and the Git collaboration specification |

## Licence

la-gram is licensed under the [Apache License, Version 2.0](LICENSE), with its [NOTICE](NOTICE). A work that
redistributes la-gram, changed or not, carries the notice and shows it wherever it shows such notices, such as
an About box (section 4(d) of the licence). la-gram's own *About la-gram* shows it.

Each diagram shows Linked.Archi's mark at its bottom right, a link to https://linked.archi. If you build on
la-gram, please keep it: it is how people find the project. That is a request; the licence does not require
it.

The Linked.Archi name and mark are not licensed with the code (section 6 of the licence). Say that your work
is built on la-gram, but don't present a changed version as la-gram or as Linked.Archi.

The open-source packages built into it are each under their own licence. Every build writes them, with the
text of each licence and notice file the package ships, to `third-party-licences.txt` beside the web app's
and the desktop renderer's `index.html`; *About la-gram* links to it.

The metamodel files it ships under `assets/` are copies of Linked.Archi's published definitions
(`https://meta.linked.archi/`), each under the licence it states — Creative Commons Attribution 4.0 for most,
Attribution-ShareAlike for a few (`core/core-vis-onto.ttl`; some entries of `catalog.ttl`, which describe
other vocabularies).
